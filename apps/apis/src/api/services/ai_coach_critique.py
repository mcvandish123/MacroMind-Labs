import logging
import re
import unicodedata
from collections.abc import Callable, Iterable
from typing import Literal, NamedTuple

from pydantic import BaseModel, Field, ValidationError

from api.core.config import settings
from api.schemas.ai_coach import (
    CritiqueFact,
    CritiqueItem,
    CritiqueRequest,
    CritiqueResult,
)
from api.schemas.pools import TeamPools
from api.schemas.scouting import (
    ChampionObservation,
    ScoutingConfidenceTier,
    ScoutingReport,
)
from api.services.champion_catalog import (
    ChampionCatalogProvider,
    SupabaseChampionCatalogProvider,
)
from api.services.grid_database import GridDatabaseError
from api.services.llm import (
    LLMKeyError,
    LLMRateLimitError,
    LLMTimeoutError,
    LLMUnavailableError,
    chat,
)
from api.services.player_pools import PlayerPoolsProvider
from api.services.scouting_stats import ScoutingStatsService

logger = logging.getLogger(__name__)

# Whether a fact is good or bad for the coach. Neutral facts can back either side.
FactSide = Literal["good", "bad", "neutral"]

# Fact kinds that can get long keep only their strongest few, so the LLM's budget is enough.
MAX_FACTS_PER_KIND = 3

# A champion counts as a regular pick from 3 games and 10% of the recorded games.
MIN_REGULAR_GAMES = 3
MIN_REGULAR_SHARE = 0.1


class _RawFact(NamedTuple):
    """One fact before it gets an F-number."""

    statement: str
    sample_size: int
    confidence: ScoutingConfidenceTier
    side: FactSide
    headline: str  # the short version, shown when the LLM's own words can't be used
    counts: list[tuple[str, int, int]]  # (champion, games with it, recorded games)
    player: str | None = None


class DraftFact(CritiqueFact):
    """A fact, plus what the code needs to check the LLM's sentences against it."""

    side: FactSide
    headline: str
    counts: list[tuple[str, int, int]]
    player: str | None = None


def build_facts(
    request: CritiqueRequest,
    coach_pools: TeamPools | None,
    opponent_report: ScoutingReport,
    catalog: dict[str, str] | None = None,
) -> list[DraftFact]:
    """Turn a finished draft and GRID data into numbered facts the LLM may cite.

    Pure function: no database and no LLM, so it can be tested with made-up data.
    """
    names = _champion_names(coach_pools, opponent_report, catalog)

    raw: list[_RawFact] = []
    if coach_pools is not None:
        raw += _pool_facts(request, coach_pools, names)
    raw += _opponent_pick_facts(request, opponent_report, names)
    raw += _ban_facts(request, opponent_report, names)
    raw += _fearless_facts(request, opponent_report, names)
    raw += _open_pick_facts(request, opponent_report, names)
    if coach_pools is not None:
        raw += _better_pick_facts(request, coach_pools, names)

    return [
        DraftFact(id=f"F{number}", **fact._asdict())
        for number, fact in enumerate(raw, start=1)
    ]


def _champion_names(
    coach_pools: TeamPools | None,
    report: ScoutingReport,
    catalog: dict[str, str] | None = None,
) -> dict[str, str]:
    """Champion ID to display name: from the team data, then the full champion list."""
    names: dict[str, str] = {}
    for observation in [*report.picks, *report.bans]:
        if observation.champion_name:
            names[observation.champion_id] = observation.champion_name
    if coach_pools is not None:
        for player in coach_pools.players:
            for record in player.champions:
                names[record.champion_id] = record.name
    return names | (catalog or {})


def _is_regular(games: int, total: int) -> bool:
    return games >= MIN_REGULAR_GAMES and games >= MIN_REGULAR_SHARE * total


def _used_champions(request: CritiqueRequest) -> set[str]:
    """Every champion that was banned, picked or locked in this draft."""
    picks = [*request.coach_picks, *request.opponent_picks]
    return {
        *(pick.champion_id for pick in picks),
        *request.coach_bans,
        *request.opponent_bans,
        *request.fearless_locked,
    }


def _pool_facts(
    request: CritiqueRequest, coach_pools: TeamPools, names: dict[str, str]
) -> list[_RawFact]:
    """For each coach pick: is it in that role's player's recorded pool?"""
    players_by_role = {
        player.role: player for player in coach_pools.players if player.role
    }
    facts: list[_RawFact] = []
    for pick in request.coach_picks:
        player = players_by_role.get(pick.role)
        if player is None:
            continue
        champion = names.get(pick.champion_id, pick.champion_id)
        record = next(
            (c for c in player.champions if c.champion_id == pick.champion_id), None
        )
        if record is None:
            side: FactSide = "bad"
            headline = f"{champion} is outside {player.name}'s recorded pool."
            statement = (
                f"{champion} ({pick.role}) is not in {player.name}'s recorded pool "
                f"of {player.games} games."
            )
        else:
            side = "good"
            headline = f"{champion} is a regular pick for {player.name}."
            statement = (
                f"{player.name} has played {champion} in {record.games} "
                f"of {player.games} recorded games."
            )
            if not _is_regular(record.games, player.games):
                side, headline = "neutral", statement
        counts = [(champion, record.games if record else 0, player.games)]
        facts.append(
            _RawFact(
                statement,
                player.games,
                player.confidence,
                side,
                headline,
                counts,
                player.name,
            )
        )
    return facts


def _opponent_fact(
    observation: ChampionObservation,
    champion: str,
    side: FactSide,
    statement: str,
    headline: str,
) -> _RawFact:
    """A fact about a champion the opponent picks: neutral when they rarely pick it."""
    if not _is_regular(observation.count, observation.denominator):
        side, headline = "neutral", statement
    return _RawFact(
        statement,
        observation.sample_size,
        observation.confidence,
        side,
        headline,
        [(champion, observation.count, observation.denominator)],
    )


def _opponent_pick_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """For each opponent pick: how often do they usually pick it?"""
    observations = {o.champion_id: o for o in report.picks}
    facts: list[_RawFact] = []
    for pick in request.opponent_picks:
        observation = observations.get(pick.champion_id)
        if observation is None or observation.count == 0:
            continue
        champion = names.get(pick.champion_id, pick.champion_id)
        statement = (
            f"The opponent picks {champion} in {observation.count} "
            f"of {observation.denominator} games."
        )
        headline = f"The opponent got {champion}, a regular pick for them."
        facts.append(_opponent_fact(observation, champion, "bad", statement, headline))
    return facts


def _ban_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """For each coach ban: did it take away one of the opponent's usual picks?"""
    observations = {o.champion_id: o for o in report.picks}
    facts: list[_RawFact] = []
    for champion_id in request.coach_bans:
        observation = observations.get(champion_id)
        if observation is None or observation.count == 0:
            continue
        champion = names.get(champion_id, champion_id)
        statement = (
            f"You banned {champion}, which the opponent picks in {observation.count} "
            f"of {observation.denominator} games."
        )
        headline = f"You banned {champion}, a regular pick for the opponent."
        facts.append(_opponent_fact(observation, champion, "good", statement, headline))
    return facts


def _fearless_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """The opponent's usual picks that are locked by Fearless, most-picked first."""
    locked = [
        o for o in report.picks if o.champion_id in request.fearless_locked and o.count
    ]
    locked.sort(key=lambda o: -o.count)
    facts: list[_RawFact] = []
    for observation in locked[:MAX_FACTS_PER_KIND]:
        champion = names.get(observation.champion_id, observation.champion_id)
        statement = (
            f"{champion}, which the opponent picks in {observation.count} "
            f"of {observation.denominator} games, is locked by Fearless this game."
        )
        headline = f"{champion}, a regular pick for the opponent, is locked."
        facts.append(_opponent_fact(observation, champion, "good", statement, headline))
    return facts


def _open_pick_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """The opponent's most-picked champions that nobody banned, picked or locked."""
    used = _used_champions(request)
    left_open = [
        o
        for o in report.picks
        if o.champion_id not in used and _is_regular(o.count, o.denominator)
    ]
    left_open.sort(key=lambda o: -o.count)
    facts: list[_RawFact] = []
    for observation in left_open[:MAX_FACTS_PER_KIND]:
        champion = names.get(observation.champion_id, observation.champion_id)
        statement = (
            f"The opponent picks {champion} in {observation.count} "
            f"of {observation.denominator} games, and it was left open: "
            f"never banned, picked or locked."
        )
        headline = f"You left {champion} open, a regular pick for the opponent."
        facts.append(_opponent_fact(observation, champion, "bad", statement, headline))
    return facts


def _better_pick_facts(
    request: CritiqueRequest, coach_pools: TeamPools, names: dict[str, str]
) -> list[_RawFact]:
    """Coach picks whose player has more games on a champion that was left open."""
    used = _used_champions(request)
    players_by_role = {
        player.role: player for player in coach_pools.players if player.role
    }
    found: list[tuple[int, _RawFact]] = []
    for pick in request.coach_picks:
        player = players_by_role.get(pick.role)
        if player is None:
            continue
        games_by_id = {c.champion_id: c.games for c in player.champions}
        picked_games = games_by_id.get(pick.champion_id, 0)
        better_id = max(
            (champion_id for champion_id in games_by_id if champion_id not in used),
            key=lambda champion_id: games_by_id[champion_id],
            default=None,
        )
        if better_id is None:
            continue
        better_games = games_by_id[better_id]
        if better_games <= picked_games or not _is_regular(better_games, player.games):
            continue
        champion = names.get(pick.champion_id, pick.champion_id)
        better = names.get(better_id, better_id)
        fact = _RawFact(
            statement=(
                f"{player.name} has more recorded games on {better} "
                f"({better_games} of {player.games}) than on {champion} "
                f"({picked_games} of {player.games}), and {better} was left open: "
                f"never banned, picked or locked."
            ),
            sample_size=player.games,
            confidence=player.confidence,
            side="bad",
            headline=f"{player.name} has more games on {better} than on {champion}.",
            counts=[
                (better, better_games, player.games),
                (champion, picked_games, player.games),
            ],
            player=player.name,
        )
        found.append((better_games - picked_games, fact))
    found.sort(key=lambda item: -item[0])
    return [fact for _gap, fact in found[:MAX_FACTS_PER_KIND]]


# --- Checking the LLM's sentences -------------------------------------------
#
# These checks compare names, numbers and a few kinds of words. They can't judge
# everything a sentence means, so the page always shows the evidence next to it.

# Things our facts never say anything about.
_UNSUPPORTED = re.compile(
    r"\b(?:(?:dis)?engag\w*|scal(?:e|es|ing)|pok(?:e|es|ing)|team[- ]?fight\w*"
    r"|(?:early|mid|late)[- ]game|snowball\w*|burst\w*|crowd control|cc"
    r"|front[- ]?lin\w*|back[- ]?line|tank\w*|div(?:e|es|ing)|split[- ]?push\w*"
    r"|wombo\w*|peel\w*|assassins?|mages?|marksm[ae]n|bruisers?|enchanters?"
    r"|carry|carries|synerg\w*|combos?|counter\w*|match-?ups?|laning|lane phase"
    r"|power[- ]?spikes?|meta|mobility|sustain|damage|wave ?clear|roam\w*|utility"
    r"|win(?:s|ning|nable|ners?|rates?)?|won|kda|kills?|gold|objectives?|dragons?|barons?"
    r"|(?:first|last|blind)[- ]?pick\w*|at (?:that|the) (?:moment|time|point))\b",
    re.IGNORECASE,
)

# Words that say a champion is played a lot, and words before them that turn that
# into advice or the opposite ("not a comfort pick", "swap it for a comfort pick").
_COMFORT = re.compile(
    r"\b(?:comfort\w*|signature|favou?rites?|go-to|staples?|familiar|experienced"
    r"|proficient|master\w*|reliable|regular(?:ly)?|usual(?:ly)?|often"
    r"|frequent(?:ly)?|well[- ]practi[cs]ed|speciali[sz]\w*|strongest|plenty"
    r"|best (?:pick|champion)s?|most[- ](?:played|picked))\b",
    re.IGNORECASE,
)
_NOT_A_CLAIM = re.compile(
    r"\b(?:not|no|never|outside|off|beyond|away|without|instead|rather|over|than"
    r"|lacks?|rarely|less|should|could|needs?|want|consider|choose|swap|switch|find"
    r"|give|use|prefer|(?:pick|draft|to) (?:an?|their|more))\b|n't\b",
    re.IGNORECASE,
)

_NEVER_PLAYED = re.compile(
    r"\b(?:off[- ]pool|never played|no (?:recorded )?games"
    r"|(?:hasn't|has not|haven't|have not) played"
    r"|(?:outside|not in|isn't in|not part of)\b[^.;]{0,30}\bpool)\b",
    re.IGNORECASE,
)

# Praise and blame, for the takeaway: unlike a point, it has no side of its own.
_PRAISE = re.compile(
    r"\b(?:good|great|fine|strong|solid|excellent|smart|perfect|ideal|safe|right|well)\b",
    re.IGNORECASE,
)
_BLAME = re.compile(
    r"\b(?:bad|poor|weak|wrong|risky|mistakes?|wasted?|problems?)\b", re.IGNORECASE
)
_ADVICE = re.compile(
    r"\b(?:not|would|should|could|next|instead|consider|ban|banning)\b|n't\b",
    re.IGNORECASE,
)
_CLAUSE_END = re.compile(r"[.,;:!?]|\b(?:and|but|while|although|though)\b")

# Words for a share of the games, with the percentages they may stand for.
_SHARE_WORDS = [
    (r"\b(?:more than|over) half\b", 50.1, 100),
    (r"\b(?:less than|under) half\b", 0, 49.9),
    (r"(?<!more than )(?<!over )(?<!less than )(?<!under )\bhalf\b", 45, 55),
    (r"\bthird of\b", 30, 36),
    (r"\bquarter of\b", 22, 28),
    (r"\bmajority\b|\bmost (?:of )?(?:(?:the|their|its|recorded) )*games\b", 50.1, 100),
    (r"\b(?:every|each) (?:single |recorded )?game\b", 100, 100),
    (r"\ball (?:of )?(?:(?:the|their|its|recorded) )*games\b", 100, 100),
    (r"\balways (?:pick|play|take|draft)", 100, 100),
]

_PERCENT = re.compile(r"(\d+(?:\.\d+)?)\s*(?:%|per ?cent\b)", re.IGNORECASE)
_SHARE = re.compile(
    r"(\d+)\s*(?:/|(?:out )?of|in|from)\s*"
    r"(?:(?:the|their|his|her|its|your|all|last|past|recorded)\s+)*(\d+)",
    re.IGNORECASE,
)

_SMALL_NUMBERS = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen "
    "fourteen fifteen sixteen seventeen eighteen nineteen"
).split()
_NUMBER_VALUES = {word: value for value, word in enumerate(_SMALL_NUMBERS)} | {
    "twice": 2,
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
    "hundred": 100,
}
_ANY_NUMBER = "|".join(_NUMBER_VALUES)
_NUMBER_WORD = re.compile(
    # "One" is often not a number ("one of their picks"), so it needs a number or games after it.
    rf"\b(?:(\w+ty)[ -]({'|'.join(_SMALL_NUMBERS[1:10])})"
    rf"|(one)(?=(?: out)? (?:of|in) (?:\d|(?:{_ANY_NUMBER})\b)| (?:recorded )?games?\b| percent)"
    rf"|({'|'.join(word for word in _NUMBER_VALUES if word != 'one')}))\b",
    re.IGNORECASE,
)

# A word, without a possessive 's: "Kai'Sa's" gives "Kai'Sa".
_WORD = re.compile(r"([^\W_]+(?:'(?!s\b)[^\W_]+)*)(?:'s\b)?")
_LONGEST_NAME = 4  # words in a champion or player name

# Capitalized words that are not names. Any other one may be an invented player.
_PLAIN_WORDS = set(
    "top jungle jungler mid middle bot bottom adc support laner lane fearless grid ai i "
    "game games draft drafts pick picks ban bans pool pools comfort champion champions "
    "opponent opponents rival rivals enemy enemies team teams player players coach coaches "
    "it this that these those he she they you we there here what which who everyone "
    "nobody nothing each both neither one".split()
)
_VERB_NEXT = re.compile(
    r"'s\b|\s+(?:has|have|had|is|was|are|were|can|could|will|would|should|might|may"
    r"|needs?|does|did|gets?|got|plays?|played|picks|picked|looks?|stays?|keeps?)\b"
)


class _KnownNames(NamedTuple):
    """Every name we know, so a name that isn't in the cited facts is noticed."""

    champions: set[str]
    players: set[str]


def _known_names(
    champion_names: Iterable[str], coach_pools: TeamPools | None
) -> _KnownNames:
    players = {_name_key(p.name) for p in coach_pools.players} if coach_pools else set()
    return _KnownNames(
        champions={_name_key(name).casefold() for name in champion_names},
        # Players may be named after ordinary words, so their case has to match.
        players={key for key in players if key not in _PLAIN_WORDS},
    )


def _normalize(text: str) -> str:
    """Plain quotes, dashes and spaces: models often write special ones."""
    text = unicodedata.normalize("NFKC", text)
    return re.sub(r"[‐‑‒–—]", "-", re.sub(r"[’‘ʼ`´]", "'", text))


def _join_words(words: Iterable[re.Match[str]]) -> str:
    return "".join(word[1] for word in words).replace("'", "")


def _name_key(name: str) -> str:
    """One spelling per name: "Kai'Sa", "KaiSa" and "Kai Sa" all give "KaiSa"."""
    return _join_words(_WORD.finditer(_normalize(name)))


def _is_supported(text: str, facts: list[DraftFact], known: _KnownNames) -> bool:
    """Do the facts contain every name, number and claim we can check in this text?"""
    text = _normalize(text)
    read = _read_names(text, facts, known)
    if read is None:
        return False
    named, rest = read

    # Numbers have to belong to the champions the text names, if it names any.
    counts = [count for fact in facts for count in fact.counts]
    counts = [count for count in counts if count[0] in named] or counts
    return (
        not _UNSUPPORTED.search(rest)
        and _numbers_match(rest, counts)
        and _pool_claims_match(rest, counts)
    )


def _judges_fairly(text: str, facts: list[DraftFact], known: _KnownNames) -> bool:
    """No praise for names with only bad facts, and no blame for names with only good ones."""
    for clause in _CLAUSE_END.split(_normalize(text)):
        read = _read_names(clause, facts, known)
        if read is None:
            return False
        named, rest = read
        sides = {
            fact.side
            for fact in facts
            if named & {fact.player, *(champion for champion, *_ in fact.counts)}
        }
        if sides == {"bad"} and _PRAISE.search(rest) and not _ADVICE.search(rest):
            return False
        if sides == {"good"} and _BLAME.search(rest):
            return False
    return True


def _read_names(
    text: str, facts: list[DraftFact], known: _KnownNames
) -> tuple[set[str], str] | None:
    """The names used in the text, and the text without them. None for a name not in the facts."""
    cited: dict[str, str] = {}
    name_parts: dict[str, str] = {}  # "Jarvan" is enough for "Jarvan IV"
    fact_words: set[str] = set()
    for fact in facts:
        fact_words |= {
            word[1].casefold() for word in _WORD.finditer(_normalize(fact.statement))
        }
        for name in [champion for champion, _games, _total in fact.counts] + (
            [fact.player] if fact.player else []
        ):
            cited[_name_key(name).casefold()] = name
            for word in _WORD.finditer(_normalize(name)):
                name_parts[word[1].casefold()] = name

    words = list(_WORD.finditer(text))
    named: set[str] = set()
    spans: list[tuple[int, int]] = []
    index = 0
    while index < len(words):
        size = min(_LONGEST_NAME, len(words) - index)
        while size:
            key = _join_words(words[index : index + size])
            if key.casefold() in cited:
                break
            if key.casefold() in known.champions or key in known.players:
                return None
            size -= 1
        word = words[index]
        if size:
            named.add(cited[key.casefold()])
            spans.append((word.start(), words[index + size - 1].end()))
        elif word[1][0].isupper():
            part = word[1].casefold()
            if part in name_parts:
                named.add(name_parts[part])
                spans.append(word.span())
            elif part not in fact_words | _PLAIN_WORDS:
                before = text[: word.start()].rstrip(" \"'(*")
                starts_sentence = not before or before[-1] in ".!?:;\n"
                if not starts_sentence or _VERB_NEXT.match(text, word.end(1)):
                    return None
        index += size or 1

    for start, end in reversed(spans):
        text = f"{text[:start]}_{text[end:]}"
    return named, text


def _numbers_match(text: str, counts: list[tuple[str, int, int]]) -> bool:
    """Every number, percentage and share has to come from these counts."""
    percentages = [100 * games / total for _name, games, total in counts if total]
    for pattern, low, high in _SHARE_WORDS:
        if re.search(pattern, text, re.IGNORECASE) and not any(
            low <= percentage <= high for percentage in percentages
        ):
            return False

    text = _NUMBER_WORD.sub(_to_digits, text)
    for match in _PERCENT.finditer(text):
        if not any(abs(float(match[1]) - p) <= 1 for p in percentages):  # rounding
            return False
    text = _PERCENT.sub(" ", text)

    shares = {(games, total) for _name, games, total in counts}
    if any((int(m[1]), int(m[2])) not in shares for m in _SHARE.finditer(text)):
        return False
    numbers = {number for share in shares for number in share}
    return all(float(n) in numbers for n in re.findall(r"\d+(?:\.\d+)?", text))


def _to_digits(match: re.Match[str]) -> str:
    tens, unit, one, other = match.groups()
    if tens and tens.lower() not in _NUMBER_VALUES:
        return match[0]
    words = [word.lower() for word in (tens, unit, one, other) if word]
    return str(sum(_NUMBER_VALUES[word] for word in words))


def _pool_claims_match(text: str, counts: list[tuple[str, int, int]]) -> bool:
    """A "comfort pick" needs a regular pick, and "never played" needs zero games."""
    if _NEVER_PLAYED.search(text) and all(games for _name, games, _total in counts):
        return False
    if any(_is_regular(games, total) for _name, games, total in counts):
        return True
    return all(
        _NOT_A_CLAIM.search(" ".join(text[: match.start()].split()[-6:]))
        for match in _COMFORT.finditer(text)
    )


# --- Critique with the LLM --------------------------------------------------

SYSTEM_PROMPT = """You are a League of Legends draft coach reviewing a practice draft.

Rules:
- Use ONLY the numbered facts you are given. Do not describe champion strengths,
  roles, playstyles, matchups or win chances unless a fact states them.
- Never suggest a counter, a matchup or a playstyle, not even as advice. The only
  advice you can give is which champion from the facts to ban, pick or avoid.
- Every strength and problem must cite one or more fact IDs, like "F2".
- Each fact is marked good, bad or neutral for the coach. A strength can't cite a
  bad fact, and a problem can't cite a good fact.
- Use only numbers, champions and players that are written in the facts you cite.
  Don't write fact IDs inside a sentence.
- The facts don't say when a champion was picked, so don't claim it either.
- If the facts are not enough to judge something, leave it out.
- Keep each point to one short sentence a coach can act on. For a problem, say
  what to ban or pick instead when a fact names a champion that was left open.

Reply with JSON only, no other text, in exactly this shape:
{"strengths": [{"point": "...", "fact_ids": ["F1"]}],
 "problems": [{"point": "...", "fact_ids": ["F2"]}],
 "takeaway": "one or two sentences based only on the facts you cited"}"""

INSUFFICIENT_DATA_MESSAGE = "Not enough games on record to critique this draft."
KEY_MESSAGE = (
    "The AI coach isn't set up: its key is missing or wrong. "
    "Ask the person who runs the server to check it."
)
RATE_LIMIT_MESSAGE = (
    "The AI coach reached its usage limit. Wait a few minutes, then try again."
)
TIMEOUT_MESSAGE = "The AI coach took too long to answer. Try again."
UNAVAILABLE_MESSAGE = "The AI coach could not answer. Try again in a minute."
UNSUPPORTED_MESSAGE = (
    "The AI coach's answer didn't match the facts, so it was left out. Try again."
)
FACTS_ONLY_NOTE = "Here are the facts from your draft."
PLAIN_FACTS_NOTE = (
    "Some lines are plain facts from the data, because the AI's wording "
    "didn't match them or the AI left them out."
)

# Weakest to strongest, so a point is never more certain than its weakest fact.
_TIER_ORDER: dict[str, int] = {"insufficient_data": 0, "low": 1, "medium": 2, "high": 3}

# A fact ID in brackets inside a sentence, like "(F2)" or "[F1, F3]".
_BRACKETED_FACT_IDS = re.compile(r"\s*[(\[][^)\]]*\bF\d+\b[^)\]]*[)\]]")


class _LLMPoint(BaseModel):
    """One point as the LLM writes it: text plus the fact IDs it cites."""

    point: str = Field(min_length=1)
    fact_ids: list[str] = Field(min_length=1)


class _LLMCritique(BaseModel):
    """The JSON shape the LLM must reply with (see SYSTEM_PROMPT)."""

    strengths: list[_LLMPoint] = Field(default_factory=list)
    problems: list[_LLMPoint] = Field(default_factory=list)
    takeaway: str | None = None


def build_messages(facts: list[DraftFact]) -> list[dict[str, str]]:
    """The chat messages for the LLM: the rules, then the numbered facts."""
    fact_lines = "\n".join(
        f"{fact.id} ({fact.side}): {fact.statement} "
        f"(sample: {fact.sample_size} games, confidence: {fact.confidence})"
        for fact in facts
    )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"Facts about this draft:\n{fact_lines}"},
    ]


def critique(
    request: CritiqueRequest,
    coach_pools: TeamPools | None,
    opponent_report: ScoutingReport,
    llm: Callable[..., str] = chat,
    catalog: dict[str, str] | None = None,
    note: str | None = None,
) -> CritiqueResult:
    """Critique a finished draft. Evidence always comes from our facts, never the LLM.

    The note tells the coach something about the data, and is shown with the critique.
    """
    # Not enough data: don't ask the LLM at all.
    if opponent_report.pick_confidence.tier == "insufficient_data":
        return CritiqueResult(
            status="insufficient_data", message=INSUFFICIENT_DATA_MESSAGE
        )
    facts = build_facts(request, coach_pools, opponent_report, catalog)
    if not facts:
        return CritiqueResult(
            status="insufficient_data", message=INSUFFICIENT_DATA_MESSAGE
        )

    try:
        reply = _ask(llm, build_messages(facts))
    except LLMUnavailableError as error:
        logger.warning("AI critique unavailable: %s", error)
        return _facts_only(facts, _failure_message(error), note)

    champion_names = _champion_names(coach_pools, opponent_report, catalog)
    known = _known_names(champion_names.values(), coach_pools)
    good_points = _check_points(reply.strengths, facts, known, wrong_side="bad")
    bad_points = _check_points(reply.problems, facts, known, wrong_side="good")
    supported = [point for point in [*good_points, *bad_points] if point.text]
    if not supported:
        return _facts_only(facts, UNSUPPORTED_MESSAGE, note)

    shown = {fact.id for point in supported for fact in point.cited}
    cited_by_llm = len(shown)
    strengths = _to_items(good_points, shown)
    problems = _to_items(bad_points, shown)
    if not problems:  # the LLM may leave out what went wrong, but the coach needs it
        bad_facts = [fact for fact in facts if fact.side == "bad"]
        bad_facts.sort(key=lambda fact: -_TIER_ORDER[fact.confidence])
        bad_facts = bad_facts[:MAX_FACTS_PER_KIND]
        problems = [_plain_item(fact) for fact in bad_facts]
        shown |= {fact.id for fact in bad_facts}
    added_plain_facts = len(shown) > cited_by_llm

    takeaway = _checked_takeaway(
        reply.takeaway, [fact for fact in facts if fact.id in shown], known
    )
    if takeaway is None:
        added_plain_facts = True
        takeaway = (
            f"Main problem: {problems[0].point}"
            if problems
            else f"Main strength: {strengths[0].point}"
        )
    notes = [note, PLAIN_FACTS_NOTE if added_plain_facts else None]
    return CritiqueResult(
        status="ok",
        strengths=strengths,
        problems=problems,
        takeaway=takeaway,
        message=" ".join(filter(None, notes)) or None,
    )


def _failure_message(error: LLMUnavailableError) -> str:
    """What the coach reads. Never the error's own text, which may hold provider details."""
    if isinstance(error, LLMKeyError):
        return KEY_MESSAGE
    if isinstance(error, LLMRateLimitError):
        return RATE_LIMIT_MESSAGE
    if isinstance(error, LLMTimeoutError):
        return TIMEOUT_MESSAGE
    return UNAVAILABLE_MESSAGE


def _plain_item(fact: DraftFact) -> CritiqueItem:
    """One fact in words written by code."""
    return CritiqueItem(
        point=fact.headline, evidence=[fact.statement], confidence=fact.confidence
    )


def _facts_only(
    facts: list[DraftFact], message: str, note: str | None
) -> CritiqueResult:
    """No usable LLM answer: show the good and bad facts, in words written by code."""
    strengths = [_plain_item(fact) for fact in facts if fact.side == "good"]
    problems = [_plain_item(fact) for fact in facts if fact.side == "bad"]
    if strengths or problems:
        message = " ".join(filter(None, [message, FACTS_ONLY_NOTE, note]))
    return CritiqueResult(
        status="unavailable", strengths=strengths, problems=problems, message=message
    )


def _ask(llm: Callable[..., str], messages: list[dict[str, str]]) -> _LLMCritique:
    """Ask the LLM, checking the reply's JSON. One retry, then give up.

    Only a reply in the wrong format is retried: errors from the LLM go straight up.
    """
    for _attempt in range(2):
        text = llm(messages, reasoning_effort="medium")
        try:
            return _LLMCritique.model_validate_json(_strip_code_fence(text))
        except ValidationError:
            continue
    raise LLMUnavailableError("LLM did not return a valid critique")


def _strip_code_fence(text: str) -> str:
    """Remove a ```json ... ``` wrapper, which models sometimes add around JSON."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else ""
        text = text.removesuffix("```").strip()
    return text


class _CheckedPoint(NamedTuple):
    """A point's real facts, and its text if those facts support the wording."""

    cited: list[DraftFact]
    text: str | None


def _check_points(
    points: list[_LLMPoint],
    facts: list[DraftFact],
    known: _KnownNames,
    wrong_side: FactSide,
) -> list[_CheckedPoint]:
    """Check each point's wording. Points without a fact that can back them are dropped."""
    facts_by_id = {fact.id: fact for fact in facts if fact.side != wrong_side}
    checked: list[_CheckedPoint] = []
    for point in points:
        unique_ids = dict.fromkeys(point.fact_ids)  # drops repeats, keeps the order
        cited = [
            facts_by_id[fact_id] for fact_id in unique_ids if fact_id in facts_by_id
        ]
        if not cited:
            continue
        text = _BRACKETED_FACT_IDS.sub("", point.point).strip()
        supported = bool(text) and _is_supported(text, cited, known)
        checked.append(_CheckedPoint(cited, text if supported else None))
    return checked


def _to_items(points: list[_CheckedPoint], shown: set[str]) -> list[CritiqueItem]:
    """Attach the evidence to each point, and say it in our own words if its wording failed.

    `shown` holds the IDs of the facts on the page, so no plain fact is shown twice.
    """
    items: list[CritiqueItem] = []
    for cited, text in points:
        if text is None:
            fact = next((fact for fact in cited if fact.id not in shown), None)
            if fact:
                shown.add(fact.id)
                items.append(_plain_item(fact))
            continue
        weakest = min(cited, key=lambda fact: _TIER_ORDER[fact.confidence])
        items.append(
            CritiqueItem(
                point=text,
                evidence=[fact.statement for fact in cited],
                confidence=weakest.confidence,
            )
        )
    return items


def _checked_takeaway(
    takeaway: str | None, shown_facts: list[DraftFact], known: _KnownNames
) -> str | None:
    """The LLM's takeaway, if the facts on the page support it."""
    text = _BRACKETED_FACT_IDS.sub("", takeaway or "").strip()
    if not text or not _is_supported(text, shown_facts, known):
        return None
    return text if _judges_fairly(text, shown_facts, known) else None


# --- Wrapper for the endpoint (Mark's PR 1.3 calls this) --------------------


def critique_draft(
    request: CritiqueRequest,
    pools_provider: PlayerPoolsProvider,
    scouting_service: ScoutingStatsService,
    llm: Callable[..., str] = chat,
    catalog_provider: ChampionCatalogProvider | None = None,
) -> CritiqueResult:
    """Load the data a critique needs, then critique the draft."""
    try:
        coach_pools = pools_provider.get_pools(request.coach_team_id)
    except GridDatabaseError:
        coach_pools = None  # The critique still works from scouting facts alone.
    opponent_report = scouting_service.get_report(
        request.opponent_team_id, game_number=request.game_number
    )
    note = None
    if opponent_report.pick_confidence.tier == "insufficient_data":
        few_games = opponent_report.pick_confidence.sample_size
        opponent_report = scouting_service.get_report(request.opponent_team_id)
        note = (
            f"The opponent has only {few_games} recorded "
            f"{'draft' if few_games == 1 else 'drafts'} for Game {request.game_number}, "
            f"so this uses all {opponent_report.pick_confidence.sample_size} of their "
            "recorded drafts."
        )
    if catalog_provider is None:
        catalog_provider = SupabaseChampionCatalogProvider(settings.database_url)
    # An unavailable catalog is empty: the names in the team data are used instead.
    catalog = {c.id: c.name for c in catalog_provider.get_catalog().champions}
    return critique(
        request, coach_pools, opponent_report, llm=llm, catalog=catalog, note=note
    )
