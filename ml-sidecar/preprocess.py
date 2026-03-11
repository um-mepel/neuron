"""Markdown preprocessing for cleaner embeddings."""

import re


_PATTERNS = [
    (re.compile(r"^#{1,6}\s+", re.MULTILINE), ""),       # headings → plain text
    (re.compile(r"\!\[([^\]]*)\]\([^\)]+\)"), ""),        # images
    (re.compile(r"\[([^\]]+)\]\([^\)]+\)"), r"\1"),       # links → anchor text only
    (re.compile(r"\[\[([^\]|]+)(\|[^\]]+)?\]\]"), r"\1"), # wikilinks → title only
    (re.compile(r"(`{3}[\s\S]*?`{3}|`[^`]+`)"), ""),     # code blocks & inline code
    (re.compile(r"^>\s+", re.MULTILINE), ""),             # blockquotes
    (re.compile(r"^[-*+]\s+", re.MULTILINE), ""),         # unordered lists
    (re.compile(r"^\d+\.\s+", re.MULTILINE), ""),         # ordered lists
    (re.compile(r"^---+$", re.MULTILINE), ""),            # horizontal rules
    (re.compile(r"(\*{1,3}|_{1,3})(.+?)\1"), r"\2"),     # bold/italic → content
    (re.compile(r"~~(.+?)~~"), r"\1"),                    # strikethrough → content
    (re.compile(r"^-{3}\n[\s\S]*?\n-{3}\n?"), ""),       # YAML frontmatter
    (re.compile(r"\s{2,}"), " "),                         # collapse whitespace
]


def clean_markdown(text: str) -> str:
    """Strip markdown syntax, keeping only semantic content for embedding."""
    for pattern, replacement in _PATTERNS:
        text = pattern.sub(replacement, text)
    return text.strip()
