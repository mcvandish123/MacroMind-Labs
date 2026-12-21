# This uses 4 real API calls and uses made-up prompts only for testing

from openai import OpenAI

from api.core.config import settings

client = OpenAI(api_key=settings.llm_api_key, base_url=settings.llm_base_url)

# Made-up prompts roughly the size of the real ones.
PROMPTS = {
    "chat": "Team A bans Champion X in 7 of 10 games and picks Champion Y first in 6 of 10. "
    "In 3 short bullet points, how should we plan our first bans?",
    "critique": "We drafted: Top Champion A, Jungle B, Mid C, Bot D, Support E. "
    "The opponent picked F, G, H, I, J. Champion C is outside our mid laner's usual pool, "
    "and the opponent picks H in 8 of 10 games. Write a short coaching critique "
    "with 3 strengths and 3 problems.",
}

for effort in ("low", "medium"):
    for name, prompt in PROMPTS.items():
        raw = client.chat.completions.with_raw_response.create(
            model=settings.llm_model,
            messages=[{"role": "user", "content": prompt}],
            max_tokens=4000,  # deliberately high, so nothing gets cut off
            reasoning_effort=effort,
        )
        r = raw.parse()
        print(
            f"{effort:6} {name:8} prompt={r.usage.prompt_tokens} "
            f"completion={r.usage.completion_tokens} finish={r.choices[0].finish_reason} "
            f"remaining_tpm={raw.headers.get('x-ratelimit-remaining-tokens')}"
        )

        if name == "critique":
            print(r.choices[0].message.content, "\n---")
