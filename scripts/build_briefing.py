#!/usr/bin/env python3
"""
Builds the office TV's 9 AM spoken briefing.

Runs in GitHub Actions, not in Supabase: the voice model is PyTorch and Supabase
edge functions are Deno sandboxes with no GPU, so they cannot host it. The runner
is free and we only need it once a day.

  1. sign in to Supabase as the officetv display account (read-only)
  2. count today's work
  3. write it as something worth listening to
  4. speak it in the coach voice (OmniVoice, free, no API key)
  5. leave briefing.mp3 + briefing.json for the workflow to publish

The voice is Jake's friend's coach voice, cloned with OmniVoice (k2-fsa) with the friend's
OK (Jake, 2026-12-04). OmniVoice's model is licensed for non-commercial use; this TV is
Jake's own screen in his own space, so that's his call. The clip lives only in the
VOICE_COACH secret, never in this repo: it is coach-new-calm in the private
soramithril/tv-voice-clips (the calmest stretch of the friend's newer recording, Dec 4;
the whole clip sounded "pretty aggressive"), packed by soramithril/tv-voice
tools/pack_voice.py.
"""

import datetime
import json
import os
import random
import sys
import urllib.request

SUPABASE_URL = "https://okoqzbdyfjfgcdgmcamq.supabase.co"
# Same publishable key the office TV ships with — it grants nothing on its own;
# the display account's login is what authorises the reads. This was the legacy
# JWT anon key until the project disabled legacy keys, after which every run
# from 2026-09-07 died at sign-in with a 401 and the TV went a month silent.
# A publishable key is not a JWT, so it only ever goes in the apikey header;
# Authorization carries the signed-in user's token and nothing else.
ANON_KEY = "sb_publishable_zN3Npl7I-6qUjilF_fhLnQ_5aMtilJk"

MODEL, MODEL_REV = "k2-fsa/OmniVoice", "3fc979d1cd72492cd679c5ac2611e0d7ac047ba1"   # pinned, same as soramithril/tv-voice
SPEED = 0.6             # the coach's clip runs about 5 words a second; 0.6 brings him to about 3, Kokoro's pace on the TV (Jake 2026-10-16)
LOUDNESS = -25.0        # LUFS: as loud as the Kokoro announcements were, so the TV's volume stays right

# Truck -> regular driver, mirroring AUTO_ASSIGNMENTS in app-leaderboard.js and
# TRUCK_DRIVERS in office-tv.html. Kept in step with those by hand; there is no
# single source for it in the database.
TRUCK_DRIVERS = [("L7 2023", "Kevin"), ("2020", "Neil")]


def post(path, payload):
    req = urllib.request.Request(
        SUPABASE_URL + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "apikey": ANON_KEY},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def get(path, token):
    req = urllib.request.Request(
        SUPABASE_URL + path,
        headers={"apikey": ANON_KEY, "Authorization": "Bearer " + token},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def sign_in():
    email = os.environ.get("OFFICETV_EMAIL")
    password = os.environ.get("OFFICETV_PASSWORD")
    if not email or not password:
        sys.exit(
            "Missing OFFICETV_EMAIL / OFFICETV_PASSWORD repo secrets.\n"
            "Add them under Settings > Secrets and variables > Actions."
        )
    res = post(
        "/auth/v1/token?grant_type=password",
        {"email": email, "password": password},
    )
    return res["access_token"]


def spoken_date(d):
    """'Monday the twentieth' — dates read aloud, not printed."""
    ordinals = {
        1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth", 6: "sixth",
        7: "seventh", 8: "eighth", 9: "ninth", 10: "tenth", 11: "eleventh",
        12: "twelfth", 13: "thirteenth", 14: "fourteenth", 15: "fifteenth",
        16: "sixteenth", 17: "seventeenth", 18: "eighteenth", 19: "nineteenth",
        20: "twentieth", 21: "twenty-first", 22: "twenty-second",
        23: "twenty-third", 24: "twenty-fourth", 25: "twenty-fifth",
        26: "twenty-sixth", 27: "twenty-seventh", 28: "twenty-eighth",
        29: "twenty-ninth", 30: "thirtieth", 31: "thirty-first",
    }
    return "%s the %s" % (d.strftime("%A"), ordinals[d.day])


def weather():
    """
    Open-Meteo — free, no key, same source and yard coordinates the board uses.
    Never fatal: a briefing without the forecast beats no briefing.
    """
    try:
        url = ("https://api.open-meteo.com/v1/forecast?latitude=44.3683&longitude=-79.6831"
               "&current=temperature_2m,weather_code&daily=temperature_2m_max"
               "&forecast_days=1&timezone=auto")
        with urllib.request.urlopen(url, timeout=15) as r:
            w = json.load(r)
        high = round(w["daily"]["temperature_2m_max"][0])
        return {"high": high, "sky": sky_word(w["current"]["weather_code"])}
    except Exception as e:
        print("weather unavailable: %s" % e)
        return None


def sky_word(code):
    """An Open-Meteo weather code as a word that reads aloud: 'snowy', 'partly cloudy'."""
    return ("clear", "mostly sunny", "partly cloudy", "overcast")[min(code, 3)] if code <= 3 else {
        45: "foggy", 48: "foggy", 51: "drizzly", 53: "drizzly", 55: "drizzly",
        61: "rainy", 63: "rainy", 65: "wet", 71: "snowy", 73: "snowy", 75: "snowy",
        80: "showery", 81: "showery", 82: "showery", 95: "stormy", 96: "stormy",
    }.get(code, "")


def morning_weather(day):
    """The low and the sky for a coming day, for the night message. Never fatal, like weather()."""
    try:
        url = ("https://api.open-meteo.com/v1/forecast?latitude=44.3683&longitude=-79.6831"
               "&daily=temperature_2m_min,weather_code&forecast_days=4&timezone=auto")
        with urllib.request.urlopen(url, timeout=15) as r:
            w = json.load(r)["daily"]
        i = w["time"].index(day.isoformat())
        return {"low": round(w["temperature_2m_min"][i]), "sky": sky_word(w["weather_code"][i])}
    except Exception as e:
        print("weather unavailable: %s" % e)
        return None


def collect(token, today):
    """Today's shape, counted the same way the board counts it."""
    live = "status=neq.Cancelled"

    def rows(query):
        return get("/rest/v1/jobs?" + query, token)

    drop_rows = rows("bin_dropoff=eq.%s&%s&select=city,dropoff_crew_id" % (today, live))
    pick_rows = rows("bin_pickup=eq.%s&%s&select=city,pickup_crew_id" % (today, live))
    junk_rows = rows("service=eq.Junk%%20Removal&junk_date=eq.%s&%s&select=assigned_crew_ids"
                     % (today, live))
    out_now = len(rows("service=eq.Bin%20Rental&bin_instatus=eq.dropped&" + live + "&select=job_id"))

    crew = {c["id"]: c["name"] for c in get("/rest/v1/crew_members?select=id,name", token)}

    # Legs per driver, and — the line that actually changes someone's morning —
    # anything still without one.
    per_driver, unassigned = {}, 0
    for r, key in ((drop_rows, "dropoff_crew_id"), (pick_rows, "pickup_crew_id")):
        for row in r:
            name = crew.get(row.get(key))
            if name:
                per_driver[name] = per_driver.get(name, 0) + 1
            else:
                unassigned += 1
    for row in junk_rows:
        if not (row.get("assigned_crew_ids") or []):
            unassigned += 1

    towns = sorted({r["city"] for r in drop_rows + pick_rows if r.get("city")})

    return {
        "drops": len(drop_rows), "picks": len(pick_rows), "junk": len(junk_rows),
        "bins_out": out_now, "towns": towns, "unassigned": unassigned,
        "drivers": sorted(per_driver.items(), key=lambda kv: -kv[1]),
        "weather": weather(),
    }


def join_towns(towns):
    if not towns:
        return ""
    if len(towns) == 1:
        return towns[0]
    if len(towns) <= 4:
        return ", ".join(towns[:-1]) + " and " + towns[-1]
    return ", ".join(towns[:3]) + " and %d other towns" % (len(towns) - 3)


def plural(n, one, many):
    """'1 bin' / '7 bins'. Grammar that only shows up when it's spoken."""
    return "%d %s" % (n, one if n == 1 else many)


def week_start(d):
    return d - datetime.timedelta(days=d.weekday())


def collect_driving(token, today):
    """
    Geotab driving from driver_scores, from the Monday of LAST week up to yesterday.
    driver_scores has one row per truck per day (driver_name holds the TRUCK's name);
    only speeding, idling and distance are real there - braking, seatbelt, fuel and
    jobs_completed always read 0 (checked 2026-11-12).
    """
    since = week_start(today) - datetime.timedelta(days=7)
    rows = get("/rest/v1/driver_scores?period_date=gte.%s&period_date=lt.%s"
               "&select=period_date,driver_name,speeding_events,idle_minutes,distance_km"
               % (since.isoformat(), today.isoformat()), token)
    return [{"day": r["period_date"], "truck": r["driver_name"], "speeding": r["speeding_events"] or 0,
             "idle": r["idle_minutes"] or 0, "km": r["distance_km"] or 0} for r in rows]


# Who drives what (Jake, 2026-11-13). Max and Jordan share three trucks with no fixed
# split, so they are reported as one pair. A truck not listed here is left out.
PEOPLE = [
    ("Kevin", ["Hino L7 2023"]),
    ("Neil", ["Hino 2020"]),
    ("Max and Jordan", ["Hino 2019", "Hino 2016", "Furniture Bank Van"]),
    ("Tyler", ["2022 - 2500 SILVERADO"]),
    ("Darrin", ["TRACTOR 4 - DARRIN"]),
]
MIN_KM = 50   # nobody is named off less driving than this in the period


def totals(rows, d0, d1):
    """Per person: km, speeding alerts, alerts per 100 km and idle minutes, days d0..d1 inclusive."""
    out = {}
    for name, trucks in PEOPLE:
        mine = [r for r in rows if r["truck"] in trucks and d0.isoformat() <= r["day"] <= d1.isoformat()]
        km = sum(r["km"] for r in mine)
        sp = sum(r["speeding"] for r in mine)
        out[name] = {"km": km, "speeding": sp, "idle": sum(r["idle"] for r in mine),
                     "rate": (100.0 * sp / km) if km else 0.0}
    return out


# ---- Wording that changes every day (Jake 2026-11-12) ----
# The numbers are always said plainly and in the same order; only the greeting,
# the sign-off and the remarks around them change. Each list is walked in a fixed
# shuffled order, one step per week for the weekday lists and one per day for
# the others, so a line only comes back after every other line in its list has
# had a turn. Nothing is stored: the date alone picks the line.

# Ted Lasso-style, to go with the coach voice (Jake 2026-12-04: "even more ted lassoy, like 3x
# more", "more of what he says"): lines in his folksy style, using only his short catchphrases
# (believe, be a goldfish, smells like potential, be curious not judgmental, barbecue sauce),
# never longer quotes from the show. The numbers in between still stay plain.
OPENERS = {
    0: ["Well, howdy, y'all! It's {date}. Mondays get a bad rap, but I think they're just misunderstood, like a porcupine that wants a hug.",
        "Good morning, team! It's {date}, and a brand new week is like a fresh jar of peanut butter. Nobody's put a knife in it yet.",
        "Hey now! It's {date}. New week, clean slate, and a whole lot of bins with our names on them.",
        "Rise and shine, folks! It's {date}. I've got a feeling about this week, and it's the good kind, like when the pie comes out of the oven.",
        "Top of the morning, y'all! It's {date}. Let's treat this week like opening day, hearts full and shoelaces tied.",
        "Good morning, everybody! It's {date}. My granny always said a Monday is just a Friday that hasn't grown up yet.",
        "Howdy, team! It's {date}. Coffee's on, the trucks are fueled, and I believe in every single one of you.",
        "Well, good morning, y'all! It's {date}. Let's start this week like a puppy at a sprinkler, all heart and no hesitation.",
        "Good morning, y'all! It's {date}, and you know what a brand new week smells like? Potential.",
        "Hey now! It's {date}. Whatever happened last week, be a goldfish. Fresh start, fresh tank."],
    1: ["Good morning, y'all! It's {date}. Tuesday is the Ringo of the week. Nobody's favorite, but the band doesn't work without it.",
        "Howdy, team! It's {date}. Yesterday's in the books, and today's a blank page just begging for some nice handwriting.",
        "Hey now! It's {date}. Day two, and we're already rolling like a tumbleweed with a tailwind.",
        "Good morning, folks! It's {date}. Tuesday is like a second date. The nerves are gone, so let's have some fun.",
        "Well, howdy! It's {date}. If Monday was the warm-up, today's the real deal.",
        "Rise and shine, y'all! It's {date}. Let's be the kind of team that makes a Tuesday feel like a Friday.",
        "Howdy, y'all! It's {date}. Here's your Tuesday homework: be curious, not judgmental."],
    2: ["Good morning, y'all! It's {date}, hump day. We're halfway up the hill, and the view keeps getting prettier.",
        "Howdy, team! It's {date}. Wednesday is the middle seat of the week, so let's make it a comfy one.",
        "Hey now! It's {date}. That's halftime, folks. Orange slices for everybody, then right back out there.",
        "Well, good morning! It's {date}. The week's half done, and y'all are doing it like champions.",
        "Rise and shine, folks! It's {date}, hump day. Even a camel needs a pep talk now and then, so this one's for you.",
        "Good morning, everybody! It's {date}. Over the hump we go, like a minivan over a speed bump. Nice and gentle.",
        "Hey now! It's {date}, hump day. Picture a big old sign on the wall that says believe, because I sure do."],
    3: ["Good morning, y'all! It's {date}. Thursday is the opening act for Friday, so let's give them a show.",
        "Howdy, team! It's {date}. One more sleep till Friday, and I'm as giddy as a kid on Christmas Eve.",
        "Hey now! It's {date}. The weekend's peeking over the fence like a nosy neighbor.",
        "Well, good morning! It's {date}. We're in the home stretch, and y'all are running like thoroughbreds.",
        "Rise and shine, folks! It's {date}. Almost Friday, and I can taste it. Tastes like barbecue.",
        "Good morning, everybody! It's {date}. Let's make today so good that Friday gets a little jealous.",
        "Good morning, team! It's {date}. Somebody asked me what I believe in, and I said, I believe in believe."],
    4: ["Happy Friday, y'all! It's {date}, and I can smell the weekend from here. Smells like pancakes and freedom.",
        "Well, howdy! It's {date}. Last game of the week, so let's leave it all out on the field.",
        "Hey now! It's {date}. Let's finish this week like the last song at a wedding, everybody out on the dance floor.",
        "Good morning, team! It's {date}. One more push, and then the weekend, sweeter than a fresh-baked biscuit.",
        "Rise and shine, y'all! It's {date}. Fridays are like dessert, and y'all earned every bite.",
        "Good morning, everybody! Friday is finally here, it's {date}. Let's go make the weekend proud of us.",
        "Happy Friday, y'all! It's {date}. Raise your coffee cups. Barbecue sauce!"],
}
CLOSERS = {
    0: ["Now go out there and be the kind of folks your grandma brags about.",
        "Y'all take care of each other out there. That's the whole playbook.",
        "Let's go have ourselves a week. I believe in y'all.",
        "Be kind, haul smart, and make this Monday wish it had met us sooner.",
        "Alright, team, hands in. On three, let's go!",
        "Now go on out there and believe."],
    1: ["Y'all go get them. I'll be cheering from the sidelines.",
        "Drive safe, smile big, and save room for lunch.",
        "Now go out there and be the best part of somebody's day.",
        "Let's keep this train rolling. Choo choo!",
        "Take care of each other out there, partners.",
        "And if somebody honks at you today, be a goldfish."],
    2: ["Downhill from here, y'all. Hands on the wheel and hearts wide open.",
        "Go make this the best Wednesday yet. I'm proud of y'all.",
        "Drive safe out there. Bins can be replaced, but y'all can't.",
        "Let's keep it moving like a conga line at a family reunion.",
        "Be good to each other out there. That's how we win.",
        "Be curious, not judgmental, and drive safe out there."],
    3: ["One more after this, y'all. Let's make it count.",
        "Finish strong, and remember, I believe in every one of you.",
        "Drive safe out there, and wave at somebody who looks like they need it.",
        "Go get them, team. Friday's waiting at the finish line with a big old hug.",
        "Take care of each other out there. Nobody hauls alone.",
        "Believe, y'all. See you out there."],
    4: ["Y'all take care of each other out there, and have yourselves a great weekend.",
        "Finish strong, then go enjoy that weekend like a golden retriever at the beach.",
        "Drive safe, and have a weekend so good it needs a sequel.",
        "Last one of the week, y'all. Let's go out like a fireworks finale.",
        "Enjoy the weekend, everybody. Y'all earned every bit of it.",
        "Have a great weekend, everybody. Barbecue sauce!"],
}
WEEKEND_BACK = "Welcome back from the long weekend, y'all! It's {date}. I missed you like a porch misses its rocking chair."

WET = ["Wet one out there, so mind those driveways. Lawns have feelings too.",
       "Rain's coming down like it's got something to prove. Take it slow on the lawns.",
       "Roads will be slicker than a greased pig at the county fair, so give yourselves extra room."]
SNOW = ["Snow's coming down, so take it slow out there. No bin is worth a ditch.",
        "Snowy one today. Treat those roads like your grandma's good china, nice and gentle.",
        "It's a snow globe out there, y'all. Watch the roads and keep it easy."]
COLD = ["Colder than a snowman's sneeze out there, so bundle up.",
        "Colder than January back home in Kansas out there. Bundle up, y'all.",
        "It's a cold one, y'all. Layers on layers, like a good lasagna."]
HOT = ["Hotter than a jalapeno in July out there, so drink lots of water.",
       "Hotter than a Kansas City barbecue pit out there, so drink lots of water.",
       "It's a scorcher, y'all. Stay hydrated, and grab some shade when you can."]
BUSY = ["Big board today. More bins than a bakery's got biscuits, so let's stay ahead of it.",
        "Big board today, busier than a Kansas City barbecue joint on game day.",
        "Busy one today, busier than a beaver in a lumberyard. Let's keep it moving.",
        "Full board today. It's a big old buffet of bins, so pace yourselves."]
# A short tag after each count, so every line has a saying (Jake 2026-12-04: "every thing has a
# ted lasso saying like bins out bins in drivers not assigned"). The count is always said first.
BINS_TAGS = ["In and out, like a cuckoo clock.",
             "Coming and going, like a good square dance.",
             "That's a whole lot of hellos and goodbyes.",
             "Out and home again, like a trusty boomerang.",
             "Bins out, bins home, everybody wins."]
NO_BINS_TAGS = ["Quiet as a church mouse in slippers.",
                "Even the bins get a day off now and then."]
DRIVER_TAGS = ["Proud of you fellas.",
               "Finest drivers this side of the Mississippi.",
               "Hands at ten and two, hearts wide open.",
               "Y'all are the engine that makes this whole thing go.",
               "Go get them, partners."]
NO_DRIVER_TAGS = ["Nobody gets left on the bench.",
                  "Every job deserves a driver, like every biscuit deserves a little butter.",
                  "Let's not leave anybody waiting at the bus stop."]
FIELD_TAGS = ["Scattered around town like Easter eggs.",
              "Out there making folks happy, one driveway at a time.",
              "That's a whole lot of bins pulling their weight.",
              "Our bins see more of the county than a mail truck."]

QUIET = ["Nice and light today, like a Sunday drive. Good day to catch up.",
         "Easy board today. Let's use it to tidy up and catch our breath.",
         "Light one today. Even a racehorse needs a stroll now and then."]


# Captain Josh (Jake 2026-12-10: "occasionally say something funny about Josh. Nothing mean.
# Call him the captain or El Capitan"). Always "Captain Josh", "the Captain" or "El Capitan",
# always on his side: funny, never at his expense. One message a day has a Josh line, taking
# turns: morning, then the driving report, then the night message (see josh_line).
JOSH = ["And a big salute to Captain Josh, who could back a trailer into a teacup.",
        "Somewhere out there, El Capitan is already three steps ahead of all of us.",
        "Captain Josh has steered more trucks than a ship's seen waves. Aye aye, Captain.",
        "Word is, when El Capitan walks in, the coffee pot stands up a little straighter.",
        "If you get stuck today, ask the Captain. Josh has never met a problem he couldn't haul away.",
        "Shout out to Captain Josh. The ship's in good hands, y'all.",
        "El Capitan can find any address in the county blindfolded. Please don't ask him to prove it.",
        "Captain Josh says keep your chin up and your tailgate shut. Wise words, Captain."]


def josh_line(kind, today):
    """A Captain Josh line on one message a day, the three kinds taking turns; otherwise None."""
    turn = {"briefing": 0, "driving": 1, "night": 2}[kind]
    if (today.toordinal() + turn) % 3:
        return None
    return pick(JOSH, "josh", today.toordinal())


def pick(lines, key, step):
    order = list(lines)
    random.Random(key).shuffle(order)
    return order[step % len(order)]


def cap(s):
    return s[0].upper() + s[1:]


def spoken_minutes(m):
    h, mm = divmod(int(m), 60)
    if not h:
        return plural(mm, "minute", "minutes")
    hours = "an hour" if h == 1 else "%d hours" % h
    return hours + ("" if mm < 5 else " and %s" % plural(mm, "minute", "minutes"))


def easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 19 * l) // 433
    month = (h + l - 7 * m + 90) // 25
    return datetime.date(y, month, (h + l - 7 * m + 33 * month + 19) % 32)


def nth_monday(y, month, n):
    first = datetime.date(y, month, 1)
    return first + datetime.timedelta(days=(0 - first.weekday()) % 7 + 7 * (n - 1))


def ontario_holidays(y):
    may24 = datetime.date(y, 5, 24)
    return {
        datetime.date(y, 1, 1): "New Year's Day",
        nth_monday(y, 2, 3): "Family Day",
        easter(y) - datetime.timedelta(days=2): "Good Friday",
        may24 - datetime.timedelta(days=may24.weekday()): "Victoria Day",
        datetime.date(y, 7, 1): "Canada Day",
        nth_monday(y, 8, 1): "the Civic Holiday",
        nth_monday(y, 9, 1): "Labour Day",
        nth_monday(y, 10, 2): "Thanksgiving",
        datetime.date(y, 12, 25): "Christmas Day",
        datetime.date(y, 12, 26): "Boxing Day",
    }


def holiday_name(d):
    return ontario_holidays(d.year).get(d)


JOKES = [   # short, said right after a name, so a call-out lands kindly
    "this ain't NASCAR, partner. The bins will wait for you, I promise.",
    "the dump will still be there, buddy. It ain't going anywhere.",
    "slow and steady, like grandma's pot roast.",
    "we haul junk, not lap records.",
    "speed limit signs aren't suggestions. They're more like love letters from the town.",
    "easy on the gas. The fuel bill has feelings too.",
    "that couch in the back wants to arrive in one piece, not in a highlight reel.",
    "ease off the gas, then be a goldfish about it. We already forgot.",
]


def joke(name, day_step):
    return "%s, %s" % (name, pick(JOKES, "joke", day_step))


def last_week_lines(rows, today, day_step):
    """Mondays: last week's best driver and the one who sped most per kilometre."""
    mon = week_start(today) - datetime.timedelta(days=7)
    t = totals(rows, mon, mon + datetime.timedelta(days=6))
    named = {n: v for n, v in t.items() if v["km"] >= MIN_KM}
    if not named:
        return []
    best = min(named, key=lambda n: named[n]["rate"])
    worst = max(named, key=lambda n: named[n]["rate"])
    lines = ["Last week's best driver: %s. Smooth as sweet tea, buddy. Proud of you." % best]
    if worst != best:
        lines.append("Most speeding: %s. %s" % (worst, joke(worst, day_step)))
    return lines


def this_week_lines(rows, today, day_step):
    """Tuesday to Friday: who is speeding less than last week, and who more."""
    mon = week_start(today)
    now = totals(rows, mon, today - datetime.timedelta(days=1))
    then = totals(rows, mon - datetime.timedelta(days=7), mon - datetime.timedelta(days=1))
    both = {n: now[n]["rate"] - then[n]["rate"] for n in now
            if now[n]["km"] >= MIN_KM and then[n]["km"] >= MIN_KM}
    if not both:
        return []
    better = min(both, key=lambda n: both[n])
    worse = max(both, key=lambda n: both[n])
    lines = []
    if both[better] <= -2:
        lines.append("Most improved this week: %s. Now that's what I call growth, partner." % better)
    if both[worse] >= 2:
        lines.append("Speeding is up for %s. %s" % (worse, joke(worse, day_step)))
    else:
        lines.append("Nobody is speeding more than last week. Y'all make an old coach proud.")
    return lines


def driving_lines(rows, today, day_step):
    if not rows:
        return []
    return last_week_lines(rows, today, day_step) if today.weekday() == 0 else this_week_lines(rows, today, day_step)


def write_driving_report(rows, today):
    """The driving report on its own, about 15 seconds (Jake, 2026-11-13): the best or most
    improved driver, the one to slow down with a joke, and nothing else."""
    body = driving_lines(rows, today, today.toordinal())
    if not body:
        return None
    j = josh_line("driving", today)
    return " ".join(["Time for the driving report, y'all."] + body + ([j] if j else []) + ["Drive safe out there."])


def remark(s, today, day_step):
    """At most one extra line: whatever matters most today."""
    nxt = today + datetime.timedelta(days=1)
    monday = today + datetime.timedelta(days=3)
    if today.weekday() == 4 and holiday_name(monday):
        return "Long weekend coming up, y'all! Monday is %s, so rest up and come back shining." % holiday_name(monday)
    if nxt.weekday() < 5 and holiday_name(nxt):
        return "Heads up, partners, tomorrow is %s." % holiday_name(nxt)

    w = s.get("weather")
    if w:
        if w["sky"] == "snowy":
            return pick(SNOW, "snow", day_step)
        if w["sky"] in ("drizzly", "rainy", "wet", "showery", "stormy"):
            return pick(WET, "wet", day_step)
        if w["high"] <= -10:
            return pick(COLD, "cold", day_step)
        if w["high"] >= 28:
            return pick(HOT, "hot", day_step)

    movements = s["drops"] + s["picks"]
    if movements >= 12:
        return pick(BUSY, "busy", day_step)
    if 1 <= movements <= 3:
        return pick(QUIET, "quiet", day_step)

    xmas = datetime.date(today.year, 12, 25)
    if datetime.date(today.year, 11, 1) <= today < xmas and (today.month == 12 or today.weekday() == 4):
        return "%s till Christmas. Santa's checking his list, so be extra nice out there." % plural((xmas - today).days, "day", "days")
    return None


def write_script(s, today):
    """
    Read aloud once across a room. The numbers are always said plainly and in
    the same order - they are what people listen for, and Jake found the long
    witty version too much (2026-10-16). Around them, the greeting, sign-off
    and remarks change every day so it never sounds like a recording
    (Jake 2026-11-12). Singular/plural still matters: "1 bins" is jarring out loud.
    """
    wd = min(today.weekday(), 4)
    week_step, day_step = today.toordinal() // 7, today.toordinal()
    date = spoken_date(today)

    yesterday = today - datetime.timedelta(days=1)
    if today.weekday() == 1 and holiday_name(yesterday):
        lines = [WEEKEND_BACK.format(date=date)]
    else:
        lines = [pick(OPENERS[wd], "open%d" % wd, week_step).format(date=date)]

    movements = s["drops"] + s["picks"]
    if movements:
        lines.append("%s today: %s out, %s back. %s"
                     % (plural(movements, "bin", "bins"), s["drops"] or "none", s["picks"] or "none",
                        pick(BINS_TAGS, "bins", day_step)))
    else:
        # Said outright so an empty day never sounds like a broken board.
        lines.append("No bins on the board today. " + pick(NO_BINS_TAGS, "nobins", day_step))

    if s.get("drivers"):
        lines.append(", ".join("%s has %d" % (n, c) for n, c in s["drivers"]) + ". "
                     + pick(DRIVER_TAGS, "drivers", day_step))

    # The only line that should change anyone's morning, so it stays.
    if s.get("unassigned"):
        lines.append("%s no driver. Kindly correct that before the trucks leave the yard. %s"
                     % (plural(s["unassigned"], "job has", "jobs have"), pick(NO_DRIVER_TAGS, "nodriver", day_step)))

    tail = []
    if s["bins_out"]:
        tail.append("%s in the field" % plural(s["bins_out"], "bin", "bins"))
    if s["junk"]:
        tail.append(plural(s["junk"], "junk removal", "junk removals"))
    if tail:
        lines.append(", ".join(tail) + ". " + pick(FIELD_TAGS, "field", day_step))

    w = s.get("weather")
    if w:
        # "minus" spelled out: the coach voice reads "-7" as "seven" (tested 2026-12-04)
        lines.append("%s%d degrees%s." % ("minus " if w["high"] < 0 else "", abs(w["high"]),
                                          " and " + w["sky"] if w["sky"] else ""))

    r = remark(s, today, day_step)
    if r:
        lines.append(r)

    j = josh_line("briefing", today)
    if j:
        lines.append(j)
    lines.append(pick(CLOSERS[wd], "close%d" % wd, week_step))
    return " ".join(lines)


def next_workday(d):
    """The next weekday after d: Friday's next one is Monday."""
    d += datetime.timedelta(days=1)
    while d.weekday() >= 5:
        d += datetime.timedelta(days=1)
    return d


# ---- The night message's sayings (Jake 2026-12-10: "very Ted Lasso inspired wording for like
# everything"). Same rules as the morning lists above: his folksy style and short catchphrases
# only, never longer quotes from the show; every count said plainly first, then its saying;
# picked by the date, so nothing repeats till its list has gone round.
NIGHT_OPENERS = {
    0: ["That's the final whistle on Monday, y'all.",
        "Well, y'all, Monday's in the books, and it went down smoother than sweet tea.",
        "Evening, team. We took Monday out for a spin and brought it home without a scratch.",
        "Howdy, night owls. One day down, and I'm prouder than a peacock at a paint store."],
    1: ["That's a wrap on Tuesday, y'all.",
        "Evening, team. Tuesday came, Tuesday saw, and y'all conquered it.",
        "Well, howdy. Tuesday's done, and it's resting easy like a hound on a porch.",
        "That's the buzzer on Tuesday, folks. Good game, everybody."],
    2: ["That's hump day in the rear-view mirror, y'all.",
        "Evening, team. We're over the hill, and it's all downhill from here, the good kind.",
        "Well, howdy. Wednesday's put to bed, so let's tuck it in nice and tight.",
        "That's the final whistle on hump day, folks. Halftime show was a hit."],
    3: ["That's a wrap for Thursday, y'all.",
        "Evening, team. Thursday's done, and Friday's warming up in the bullpen.",
        "Well, howdy. One more sleep till Friday, and I'm wiggling like a puppy.",
        "That's the buzzer on Thursday, folks. Y'all played it like champions."],
    4: ["That's the final whistle on the week, y'all!",
        "Well, howdy, weekend! Friday's in the books, and y'all earned every minute of what comes next.",
        "Evening, team. Week's done, the bins are tucked in, and the weekend's knocking.",
        "That's a wrap on the whole week, folks. Barbecue sauce!"],
}
DROP_TAGS = ["Planted all over town like tulip bulbs.",
             "Each one a brand new friend for somebody's driveway.",
             "Delivered with a smile and a wave, the way grandma taught us.",
             "Set down gentler than a mama robin on her nest.",
             "Out there waiting like a good dog by the door."]
PICK_TAGS = ["Home safe, like a runner sliding into home plate.",
             "Brought back full of stories, like kids home from summer camp.",
             "Every one of them a job well done.",
             "Headed home like geese in the fall.",
             "Back in the barn, happy as clams."]
NO_DROPS = ["Even the bins get a breather."]
NO_PICKS = ["They're all out making friends."]
JUNK_TAGS = ["Somebody's garage can breathe again tonight.",
             "That's more space for somebody's dreams.",
             "One person's junk, and our pleasure.",
             "Cleaner than a whistle on Sunday morning."]
NO_BINS_TONIGHT = ["Quiet as a library on a Saturday.",
                   "Even a racehorse gets a day in the pasture."]
TONIGHT_TAGS = ["Tucked in all over the county like kids at a sleepover.",
                "Standing guard out there like little green soldiers.",
                "Sleeping under the stars, every last one of them.",
                "Our bins see more of the county than the moon does."]
TOMORROW_TAGS = ["Smells like potential.",
                 "I can't wait to see what y'all do with it.",
                 "Rest up, because that board's got our names on it.",
                 "Bright and early, like the rooster says."]
EMPTY_TOMORROW = ["The phones can still ring, and I believe they will.",
                  "A blank page, just waiting for some nice handwriting."]
NIGHT_SNOW = ["So leave a few minutes early, and treat those roads like grandma's good china.",
              "Snow globe in the morning, y'all. Slow and steady wins it.",
              "Bring your mittens and your patience."]
NIGHT_WET = ["Wet one in the morning, so mind those driveways. Lawns have feelings too.",
             "Rain on the way, so give yourselves extra room out there.",
             "Bring a jacket, and maybe a duck, if you've got one."]
NIGHT_COLD = ["Colder than a snowman's sneeze, so bundle up.",
              "Layers on layers, like a good lasagna.",
              "Warm the trucks up good, and yourselves too."]
NIGHT_CHILLY = ["A frosty one, so scrape those windshields.",
                "Chilly, so grab a toque and a hot coffee.",
                "Crisp as a fresh apple, so dress warm."]
NIGHT_MILD = ["Not bad at all, so enjoy it.",
              "Pleasant as a porch swing.",
              "Good hauling weather, y'all."]
NIGHT_CLOSERS = {
    0: ["Go on home and rest up. I believe in y'all. Good night, everybody.",
        "Be a goldfish about anything that went sideways today. Good night, team.",
        "Thanks for all the hustle, y'all. Sleep tight."],
    1: ["Get some rest, partners. Good night, everybody.",
        "Y'all were the best part of somebody's day today. Good night.",
        "Sleep tight, and don't let the bin bugs bite. Good night, team."],
    2: ["Halfway there, y'all. Go rest those boots. Good night, everybody.",
        "Be curious, not judgmental, and get some sleep. Good night, team.",
        "Proud of every one of y'all. Good night."],
    3: ["One more sleep, then Friday. Good night, everybody.",
        "Rest up, because tomorrow we finish strong. Good night, team.",
        "Believe, y'all. See you in the morning. Good night."],
    4: ["Have yourselves a great weekend, everybody. Good night.",
        "Go enjoy that weekend like a golden retriever at the beach. Good night, team.",
        "Rest up and have a weekend so good it needs a sequel. Good night, y'all.",
        "Thanks for a heck of a week. Barbecue sauce, and good night!"],
}


def night_weather_tag(w, step):
    if w["sky"] == "snowy":
        return pick(NIGHT_SNOW, "nsnow", step)
    if w["sky"] in ("drizzly", "rainy", "wet", "showery", "stormy"):
        return pick(NIGHT_WET, "nwet", step)
    if w["low"] <= -10:
        return pick(NIGHT_COLD, "ncold", step)
    if w["low"] <= 0:
        return pick(NIGHT_CHILLY, "nchilly", step)
    return pick(NIGHT_MILD, "nmild", step)


def write_night(today, done, nxt, next_day, w):
    """
    The 6:40 PM night message (Jake 2026-12-10), the last thing H.A.U.L. says before the TV
    goes dark at 6:45: what today's board held, the bins left out overnight, the next
    working day's board, and the morning weather. Every count is said plainly, then a saying.
    """
    wd = min(today.weekday(), 4)
    week_step, step = today.toordinal() // 7, today.toordinal()
    lines = [pick(NIGHT_OPENERS[wd], "nopen%d" % wd, week_step)]
    # A saying after every other count, not all of them (Jake 2026-12-10: "maybe less ted lasso
    # like every other"); which ones get it flips from day to day.
    said = [0]

    def say(count, saying):
        lines.append(count + (" " + saying if (said[0] + step) % 2 == 0 else ""))
        said[0] += 1

    if done["drops"] + done["picks"]:
        if done["drops"]:
            say("We dropped off %s today." % plural(done["drops"], "bin", "bins"), pick(DROP_TAGS, "ndrop", step))
        else:
            say("No drop-offs today.", NO_DROPS[0])
        if done["picks"]:
            say("And we picked up %s." % plural(done["picks"], "bin", "bins"), pick(PICK_TAGS, "npick", step))
        else:
            say("No pickups today.", NO_PICKS[0])
    else:
        say("No bins on the board today.", pick(NO_BINS_TONIGHT, "nnobins", step))
    if done["junk"]:
        say("Plus %s." % plural(done["junk"], "junk removal", "junk removals"), pick(JUNK_TAGS, "njunk", step))
    if done["bins_out"]:
        say("%s out in the field tonight." % plural(done["bins_out"], "bin is", "bins are"), pick(TONIGHT_TAGS, "ntonight", step))

    when = "Tomorrow" if next_day == today + datetime.timedelta(days=1) else next_day.strftime("%A")
    if holiday_name(next_day):
        lines.append("%s is %s." % (when, holiday_name(next_day)))
    if nxt["drops"] + nxt["picks"]:
        board = "%s, %s going out and %s coming home" % (when, plural(nxt["drops"], "bin", "bins") if nxt["drops"] else "none",
                                                         plural(nxt["picks"], "bin", "bins") if nxt["picks"] else "none")
        if nxt["junk"]:
            board += ", and %s" % plural(nxt["junk"], "junk removal", "junk removals")
        say(board + ".", pick(TOMORROW_TAGS, "ntomorrow", step))
    elif nxt["junk"]:
        say("%s, no bins yet, and %s." % (when, plural(nxt["junk"], "junk removal", "junk removals")), pick(TOMORROW_TAGS, "ntomorrow", step))
    else:
        say("Nothing on the board for %s yet." % ("tomorrow" if when == "Tomorrow" else when), pick(EMPTY_TOMORROW, "nempty", step))
    if nxt["unassigned"]:
        say("%s a driver." % plural(nxt["unassigned"], "job still needs", "jobs still need"), pick(NO_DRIVER_TAGS, "nodriver", step))
    if w:
        # "minus" spelled out: the coach voice reads "-7" as "seven" (tested 2026-12-04)
        say("%s morning, %s%d degrees%s." % (when, "minus " if w["low"] < 0 else "", abs(w["low"]),
                                            " and " + w["sky"] if w["sky"] else ""), night_weather_tag(w, step))
    j = josh_line("night", today)
    if j:
        lines.append(j)
    lines.append(pick(NIGHT_CLOSERS[wd], "nclose%d" % wd, week_step))
    return " ".join(lines)


def speak(text, out_wav):
    """The coach, cloned from the VOICE_COACH secret: {"text": what the clip says, "ogg": base64 Ogg/Opus}."""
    import base64
    import tempfile
    import numpy as np
    import pyloudnorm
    import soundfile as sf
    import torch
    from huggingface_hub import snapshot_download
    from omnivoice import OmniVoice
    from pyloudnorm.iirfilter import IIRfilter

    clip = json.loads(os.environ["VOICE_COACH"])
    ref = os.path.join(tempfile.mkdtemp(), "coach.ogg")
    with open(ref, "wb") as f:
        f.write(base64.b64decode(clip["ogg"]))
    torch.set_num_threads(os.cpu_count())
    model = OmniVoice.from_pretrained(snapshot_download(MODEL, revision=MODEL_REV), device_map="cpu", dtype=torch.float32)
    audio = model.generate(text=text, ref_audio=ref, ref_text=clip["text"], language="en", speed=SPEED)[0]
    audio = np.asarray(audio, dtype=np.float64).squeeze()
    # softer: his recording is high-energy throughout, so take the edge off (5 dB less above 3 kHz)
    # and add a little warmth (2 dB more below 250 Hz). Jake approved this sound 2026-12-04
    audio = IIRfilter(-5.0, 0.707, 3000.0, 24000, "high_shelf").apply_filter(audio)
    audio = IIRfilter(2.0, 0.707, 250.0, 24000, "low_shelf").apply_filter(audio)
    audio *= 10 ** ((LOUDNESS - pyloudnorm.Meter(24000).integrated_loudness(audio)) / 20)
    sf.write(out_wav, audio.astype(np.float32), 24000)


def main():
    today = datetime.date.today()

    # BRIEFING_TEXT bypasses the database entirely, so the voice can be auditioned
    # before the Supabase secrets exist — and so the pipeline (model download,
    # phonemiser, encode, publish) is proven separately from the data side.
    # BRIEFING_KIND picks which announcement this run makes: the morning briefing, the
    # afternoon driving report, or the night message. Each is its own file on the release.
    kind = os.environ.get("BRIEFING_KIND", "").strip() or "briefing"
    if kind not in ("briefing", "driving", "night"):
        sys.exit("BRIEFING_KIND must be briefing, driving or night, not %r" % kind)
    override = os.environ.get("BRIEFING_TEXT", "").strip()
    if override:
        print("BRIEFING_TEXT set — speaking that instead of today's numbers.")
        stats, text = {"sample": True}, override
    elif kind == "briefing":
        token = sign_in()
        stats = collect(token, today.isoformat())
        text = write_script(stats, today)
    elif kind == "night":
        token, next_day = sign_in(), next_workday(today)
        done, nxt = collect(token, today.isoformat()), collect(token, next_day.isoformat())
        stats = {"today": done, "next": nxt, "next_day": next_day.isoformat()}
        text = write_night(today, done, nxt, next_day, morning_weather(next_day))
    else:
        rows = collect_driving(sign_in(), today)
        stats, text = {"rows": len(rows)}, write_driving_report(rows, today)
        if not text:
            sys.exit("No driving to report for %s" % today)

    print("--- %s script ---" % kind)
    print(text)
    print("-----------------------")

    speak(text, kind + ".wav")

    with open(kind + ".json", "w", encoding="utf-8") as f:
        json.dump({"date": today.isoformat(), "text": text, "stats": stats}, f, indent=1)


if __name__ == "__main__":
    main()
