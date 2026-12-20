"""Extract explicit Indonesian allergy declarations from customer turns."""

import re


_ALLERGENS = frozenset({
    "cumi", "gluten", "ikan", "kacang", "kedelai", "kepiting", "seafood", "susu", "telur", "udang",
})
_ALLERGEN_ALIASES = {"cumi-cumi": "cumi"}
_SUBJECT = r"(?:(?:saya|aku|gue|gua)\s+)?"
_NEGATION = r"tidak|tak|nggak|enggak|gak|ga|bukan"
_DECLARATION = re.compile(
    rf"^{_SUBJECT}(?:(?P<negative>{_NEGATION})\s+)?alergi\s+"
    r"(?:(?:sama|terhadap|pada)\s+)?(?P<foods>.+)$"
)
_CORRECTION_PREFIX = re.compile(r"^(?:ralat|koreksi|maksudnya|maaf)\b[,\s]*")
_CORRECTION = re.compile(
    rf"^{_SUBJECT}bukan\s+(?!alergi\b)(?P<old>.+?)"
    r"(?:,?\s+(?:tetapi|tapi|melainkan)\s+(?P<new>.+))?$"
)
_SENTENCE = re.compile(r"([^.!?;\n]+)([.!?;\n]|$)")
_CONTRAST = re.compile(r",?\s+(?:tetapi|tapi|melainkan)\s+")
_FOOD_SEPARATOR = re.compile(r"[,]\s*(?:dan\s+)?|\s+(?:dan|serta)\s+|\s*&\s*")
_SAFE_FOOD_CLAUSE = re.compile(
    r",\s*(?:dan\s+)?(?P<foods>[^,]+?)\s+(?:masih\s+)?aman(?=\s*(?:,|$))"
)


def _canonical_food(item: str) -> str:
    food = item.strip()
    return _ALLERGEN_ALIASES.get(food, food)


def _food_list(text: str) -> list[str]:
    """Read canonical names until the declaration leaves the food list."""
    for safe_clause in _SAFE_FOOD_CLAUSE.finditer(text):
        safe_foods = _FOOD_SEPARATOR.split(safe_clause["foods"])
        if all(_canonical_food(item) in _ALLERGENS for item in safe_foods):
            text = text[:safe_clause.start()]
            break

    foods = []
    for item in _FOOD_SEPARATOR.split(text):
        food = _canonical_food(item)
        if food not in _ALLERGENS:
            break
        foods.append(food)
    return foods


def _apply_declaration(clause: str, allergens: dict[str, None]) -> None:
    match = _DECLARATION.fullmatch(clause)
    if match is None:
        return
    for food in _food_list(match["foods"]):
        if match["negative"]:
            allergens.pop(food, None)
        else:
            allergens[food] = None


def extract_dietary_allergens(turns_text: str) -> dict:
    """Keep customer notes and return distinct active allergens in declaration order."""
    allergens: dict[str, None] = {}
    for sentence, punctuation in _SENTENCE.findall(turns_text.casefold()):
        if punctuation == "?":
            continue
        sentence = _CORRECTION_PREFIX.sub("", " ".join(sentence.split()))
        correction = _CORRECTION.fullmatch(sentence)
        if correction:
            old_foods = _food_list(correction["old"])
            replaced = any(food in allergens for food in old_foods)
            for food in old_foods:
                allergens.pop(food, None)
            replacement = correction["new"] or ""
            if replaced:
                for food in _food_list(replacement):
                    allergens[food] = None
            _apply_declaration(replacement, allergens)
            continue
        for clause in _CONTRAST.split(sentence):
            _apply_declaration(clause, allergens)
    return {"dietary_notes": turns_text, "allergens": list(allergens)}


_DIET = re.compile(
    r"\b(?:alergi|pantangan|tanpa|jangan (?:pakai|pake|pedas|pedes|kasih)|"
    r"(?:tidak|gak|ga|nggak) *(?:bisa makan|pedas|pedes)|"
    r"nasi (?:sedikit|setengah)|dipisah|pisahkan|vegetarian|vegan|intoleransi)\b", re.I
)
_ADD = re.compile(
    r"^(?:tolong |mohon )?tambah(?:kan)? (?:alergi (?P<food>.+?)|"
    r"(?P<list>.+?) ke (?:daftar )?alergi(?: saya)?)(?: juga)?$", re.I
)


def review_dietary(turns_text: str) -> dict:
    """WhatsApp evidence only. Never use the message as saved kitchen instructions."""
    evidence, declarations = [], []
    for sentence, punctuation in _SENTENCE.findall(turns_text):
        if punctuation == "?":
            continue
        sentence = " ".join(sentence.split())
        if re.match(r"^(?:apa(?:kah)?|ada(?:kah)?|menu|boleh(?:kah)?)\b", sentence, re.I):
            continue
        # Separate unrelated requests without splitting comma-separated foods.
        for chunk in re.split(r",\s*(?=(?:saya |aku |tolong |jangan |tanpa |senin |skip |besok ))", sentence, flags=re.I):
            if not _DIET.search(chunk) and not (evidence and _CORRECTION_PREFIX.match(chunk.casefold())):
                continue
            evidence.append(chunk)
            normalized = re.sub(r"^(?:oh iya,?\s+|kak,?\s+)", "", chunk.casefold())
            normalized = re.sub(r"\bsudah tidak alergi\b", "tidak alergi", normalized)
            added = _ADD.fullmatch(normalized)
            if added:
                normalized = "alergi " + (added["food"] or added["list"])
            declarations.append(normalized)
    result = extract_dietary_allergens("\n".join(declarations))
    return {"dietary_notes": "\n".join(evidence) or None, "allergens": result["allergens"]}
