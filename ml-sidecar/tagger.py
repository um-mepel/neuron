"""KeyBERT-based tag extraction."""

from keybert import KeyBERT
from protocol import TagInfo


class Tagger:
    def __init__(self):
        self.model: KeyBERT | None = None

    def ensure_loaded(self, sentence_model=None):
        if self.model is None:
            if sentence_model:
                self.model = KeyBERT(model=sentence_model)
            else:
                self.model = KeyBERT(model="all-MiniLM-L6-v2")

    def extract_tags(
        self, text: str, top_k: int = 8, sentence_model=None
    ) -> list[TagInfo]:
        self.ensure_loaded(sentence_model)

        if len(text.strip()) < 20:
            return []

        try:
            keywords = self.model.extract_keywords(
                text,
                keyphrase_ngram_range=(1, 2),
                stop_words="english",
                top_n=top_k,
                use_mmr=True,
                diversity=0.5,
            )
            return [
                TagInfo(tag=kw, score=round(score, 4))
                for kw, score in keywords
            ]
        except Exception:
            return []
