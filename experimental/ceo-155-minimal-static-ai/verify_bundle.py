"""Local-file HTML navigation and inert markup checks; no browser or network."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
import sys, json
root = Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).parent/'export').resolve()
class Check(HTMLParser):
    def __init__(self, file):
        super().__init__(convert_charrefs=True); self.file=file; self.links=0
    def handle_starttag(self, tag, attrs):
        attrs=dict(attrs)
        assert tag not in ('script','iframe','img','object','embed'), (self.file, tag)
        assert not any(k.lower().startswith('on') for k in attrs), (self.file, attrs)
        if tag=='a':
            target=urlsplit(urljoin(self.file.as_uri(),attrs['href']))
            if target.scheme=='file':
                file=Path(unquote(target.path)).resolve()
                assert file.is_relative_to(root) and file.is_file(), (self.file, attrs)
                self.links+=1
count=links=0
for file in root.rglob('*.html'):
    parser=Check(file);parser.feed(file.read_text());links+=parser.links;count+=1
print(json.dumps(dict(html_files=count, local_file_links=links, network_requests=0, result='PASS', limitation='parsed file navigation, not graphical browser or physical media')))
