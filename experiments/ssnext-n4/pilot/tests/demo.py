"""Produce one portable HTML file. This only inlines the existing app source."""
from pathlib import Path
src=Path('app/decision.mjs').read_text().replace('export function','function')
page=Path('app/index.html').read_text()
target="import { decide } from './decision.mjs'"
assert page.count(target)==1
Path('Screen-Spec-N4-demo.html').write_text(page.replace(target,"const decide=(()=>{\n"+src+"\nreturn decide;})();"))
