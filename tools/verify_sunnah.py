"""Compare excerpts to a pinned digital edition, not an independent hadith grading."""
import base64
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
REVISION = 'df57907be35291c91ad6a6691180e22ca9920784'
BOOKS = {'muslim': 'Sahih Muslim', 'bukhari': 'Sahih al Bukhari'}


def verify(entry, document):
    row, = document['hadiths']
    number, _, variant = str(row['arabicnumber']).partition('.')
    if (document['metadata']['name'] != BOOKS[entry['book']]
            or row['hadithnumber'] != entry['sourceId']
            or int(number) != entry['number'] or variant not in ('', '01')
            or not entry['excerpt'].strip() or entry['excerpt'] not in row['text']):
        raise ValueError(f"Source mismatch: {entry['book']} {entry['number']}")


def main():
    records = json.loads((ROOT / 'src/data/sunnah.json').read_text(encoding='utf-8'))
    if not records:
        raise ValueError('Empty register')
    for entry in records:
        book = entry['book']
        if book not in BOOKS:
            raise ValueError('Unknown edition')
        path = f"editions/ara-{book}/{int(entry['sourceId'])}.json"
        url = f'https://api.github.com/repos/fawazahmed0/hadith-api/contents/{path}?ref={REVISION}'
        with urlopen(url, timeout=15) as response:
            document = json.loads(base64.b64decode(json.load(response)['content']))
        verify(entry, document)
        print('MATCH', book, entry['number'], path)


if __name__ == '__main__':
    main()
