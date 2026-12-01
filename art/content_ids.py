import json, os
def items():
    return json.load(open(os.path.join(os.path.dirname(__file__), 'content_items.json')))
