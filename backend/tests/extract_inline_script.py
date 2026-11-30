from html.parser import HTMLParser
import sys


class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inline = False

    def handle_starttag(self, tag, attrs):
        self.inline = tag == "script" and not any(key == "src" for key, _ in attrs)

    def handle_data(self, data):
        if self.inline:
            sys.stdout.write(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.inline = False


with open(sys.argv[1], encoding="utf-8") as source:
    parser = InlineScripts()
    parser.feed(source.read())
