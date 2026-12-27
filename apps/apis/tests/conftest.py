import os

# Runs before any test imports the app: tests must never read or write the team's Supabase data,
# even when the local .env has a DATABASE_URL.
os.environ["DATABASE_URL"] = ""
os.environ["SCOUTING_WARMUP"] = "false"
