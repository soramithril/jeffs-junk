#!/usr/bin/env python3
"""Version bump for a deploy, in one command:  python scripts/bump.py

Does by hand-proof what CLAUDE.md steps 2 and 2b ask for:

  1. N = the version on origin/main (fetched fresh) + 1. Read from GitHub, not
     from this clone, because another session may have shipped since the branch
     was cut - that is how v585 turned out to be v594 mid-session.
  2. version.txt, APP_VERSION in app.js and app.js?v= in index.html all go to N.
  3. Every changed file that a page loads with ?v= gets ?v=N on EVERY page at
     the repo root that loads it. Each page carries its own number.

"Changed" means different from origin/main: committed on this branch or still
uncommitted. Run it again after more edits, or after main moved, and it brings
everything to the right N; it never double-bumps.

It only edits files. Committing and pushing stay with you, and the pre-push
tripwire (prepush_check.py) still checks the result.
"""
import io
import os
import re
import subprocess
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def git(*args):
    r = subprocess.run(('git',) + args, cwd=REPO, capture_output=True,
                       text=True, encoding='utf-8', errors='replace')
    if r.returncode != 0:
        sys.exit('git %s failed: %s' % (' '.join(args), r.stderr.strip()))
    return r.stdout


def read(name):
    with io.open(os.path.join(REPO, name), encoding='utf-8', newline='') as f:
        return f.read()


def write(name, text):
    with io.open(os.path.join(REPO, name), 'w', encoding='utf-8', newline='') as f:
        f.write(text)


def sub_once(pattern, repl, text, what):
    out, n = re.subn(pattern, repl, text)
    if n != 1:
        sys.exit('Expected exactly one %s, found %d.' % (what, n))
    return out


def main():
    git('fetch', '--quiet', 'origin', 'main')
    live = git('show', 'origin/main:version.txt').strip()
    if not live.isdigit():
        sys.exit('version.txt on origin/main is not a number: %r' % live)
    n = str(int(live) + 1)

    changed = set(git('diff', '--name-only', 'origin/main...HEAD').split())
    changed |= set(git('diff', '--name-only', 'HEAD').split())
    changed -= {'version.txt'}

    pages = sorted(f for f in git('ls-files').split()
                   if f.endswith('.html') and '/' not in f)
    texts = {p: read(p) for p in pages}

    def loaded(path):
        ref = re.compile(re.escape(path) + r'\?v=[0-9]+')
        return [p for p in pages if ref.search(texts[p])]

    # index.html counts on its own: people must reload to get it. The other pages
    # (TV, kiosk, phone) are not the dashboard, so a change to one bumps nothing.
    site = sorted(f for f in changed if f == 'index.html' or loaded(f))
    if not site:
        print('Nothing a page loads has changed since origin/main (v%s). No bump needed.' % live)
        return

    # The three in lockstep. Changing APP_VERSION changes app.js, so app.js
    # always gets a new ?v= on every page that loads it.
    old = read('version.txt')
    write('version.txt', old.replace(old.strip(), n) if old.strip() else n)
    write('app.js', sub_once(r"var APP_VERSION = '\d+';",
                             "var APP_VERSION = '%s';" % n, read('app.js'),
                             'APP_VERSION line in app.js'))

    done = []
    for path in sorted(set(site) | {'app.js'}):
        if path in pages:
            continue
        ref = re.compile('(' + re.escape(path) + r'\?v=)[0-9]+')
        for p in loaded(path):
            new = ref.sub(lambda m: m.group(1) + n, texts[p])
            if new != texts[p]:
                texts[p] = new
                done.append('%s in %s' % (path, p))
    for p in pages:
        write(p, texts[p])

    if 'app.js?v=' + n not in texts['index.html']:
        sys.exit('index.html does not load app.js?v=%s after the bump.' % n)
    print('v%s -> v%s' % (live, n))
    print('version.txt, APP_VERSION and these ?v= numbers now say %s:' % n)
    for line in done:
        print('  ' + line)


if __name__ == '__main__':
    main()
