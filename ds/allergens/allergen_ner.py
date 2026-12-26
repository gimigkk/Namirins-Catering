"""Extract explicit Indonesian allergy declarations from customer turns."""

import re


_ALLERGENS = frozenset({
    "cumi", "gluten", "ikan", "kacang", "kedelai", "kepiting", "seafood", "susu", "telur", "udang",
})
_ALLERGEN_ALIASES = {"cumi-cumi": "cumi"}
_PERSON = r"(?:saya|sy|aku|ak|aq|gue|gua|gw)"
_SUBJECT = rf"(?:{_PERSON}\s+)?"
_NEGATION = r"tidak|tak|nggak|enggak|gak|ga|bukan"
_AUXILIARY = r"(?:(?:juga|memang|emang|ada|punya)\s+){0,2}"
_SEVERITY = frozenset({"sangat", "berat", "parah", "banget", "sekali", "akut"})
_POLITE = frozenset({"ya", "yaa", "kak", "kakk", "min", "kok", "nih", "sih", "deh", "dong", "juga", "aja", "saja"})
# "Tidak alergi udang saja" means "not only shrimp", so these words may not be ignored in a denial.
_POLITE_DENIAL = _POLITE - {"juga", "aja", "saja"}
_DECLARATION = re.compile(
    rf"^{_SUBJECT}{_AUXILIARY}(?:(?P<negative>{_NEGATION})\s+)?{_AUXILIARY}(?P<sangat>sangat\s+)?alergi\b[\s:]*"
    r"(?P<severity>(?:(?:berat|parah|banget|sekali|akut)\s+){0,2})(?:(?:sama|terhadap|pada)\s+)?(?P<foods>.+)$"
)
_GREETING = re.compile(r"^(?:(?:oh (?:iya|ya)|halo|hai|hi|kakk?|min)\b[,\s]*)+", re.I)
_CORRECTION_PREFIX = re.compile(r"^(?:ralat|koreksi|maksudnya|maaf)\b[,\s]*")
_CORRECTION = re.compile(
    rf"^{_SUBJECT}bukan\s+(?!alergi\b)(?P<old>.+?)"
    r"(?:,?\s+(?:tetapi|tapi|melainkan)\s+(?P<new>.+))?$"
)
_SENTENCE = re.compile(r"([^.!?;\n]+)([.!?;\n]|$)")
_CONTRAST = re.compile(r",?\s+(?:tetapi|tapi|melainkan)\s+")
_FOOD_SEPARATOR = re.compile(r"[,]\s*(?:dan\s+)?|\s+(?:dan|serta|sama|plus)\s+|\s*[&/+]\s*")
_SAFE_FOOD_CLAUSE = re.compile(
    r",\s*(?:dan\s+)?(?P<foods>[^,]+?)\s+(?:masih\s+)?aman(?=\s*(?:,|$))"
)


def _canonical_food(item: str, ignored: frozenset = _POLITE) -> str:
    words = re.findall(r"[\w-]+", item)
    while len(words) > 1 and words[-1] in ignored:
        words.pop()
    food = " ".join(words)
    return _ALLERGEN_ALIASES.get(food, food)


def _food_list(text: str, ignored: frozenset = _POLITE) -> list[str]:
    """Read canonical names until the declaration leaves the food list."""
    for safe_clause in _SAFE_FOOD_CLAUSE.finditer(text):
        safe_foods = _FOOD_SEPARATOR.split(safe_clause["foods"])
        if all(_canonical_food(item) in _ALLERGENS for item in safe_foods):
            text = text[:safe_clause.start()]
            break

    foods = []
    for item in _FOOD_SEPARATOR.split(text):
        food = _canonical_food(item, ignored)
        if food not in _ALLERGENS:
            break
        foods.append(food)
    return foods


def _apply_declaration(clause: str, allergens: dict[str, None]) -> bool:
    """Returns whether the clause denies an allergy, so that "tapi <food>" after it names the real one."""
    match = _DECLARATION.fullmatch(clause)
    if match is None:
        return False
    if not match["negative"]:
        allergens.update(dict.fromkeys(_food_list(match["foods"], _POLITE | _SEVERITY)))
    elif not (match["sangat"] or match["severity"]):
        # "Tidak alergi berat" denies the severity, not the allergy.
        for food in _food_list(match["foods"], _POLITE_DENIAL):
            allergens.pop(food, None)
        return bool(_food_list(match["foods"]))
    return False


def extract_dietary_allergens(turns_text: str) -> dict:
    """Keep customer notes and return distinct active allergens in declaration order."""
    allergens: dict[str, None] = {}
    for sentence, punctuation in _SENTENCE.findall(turns_text.casefold()):
        if punctuation == "?":
            continue
        sentence = _CORRECTION_PREFIX.sub("", _GREETING.sub("", " ".join(sentence.split())))
        correction = _CORRECTION.fullmatch(sentence)
        if correction:
            old_foods = _food_list(correction["old"], _POLITE_DENIAL)
            replaced = any(food in allergens for food in old_foods)
            for food in old_foods:
                allergens.pop(food, None)
            replacement = correction["new"] or ""
            if replaced:
                for food in _food_list(replacement):
                    allergens[food] = None
            _apply_declaration(replacement, allergens)
            continue
        denied = False
        for clause in _CONTRAST.split(sentence):
            named = _food_list(clause)
            if denied and len(named) == len(_FOOD_SEPARATOR.split(clause)):
                allergens.update(dict.fromkeys(named))
            denied = _apply_declaration(clause, allergens)
    return {"dietary_notes": turns_text, "allergens": list(allergens)}


_DIET = re.compile(
    r"\b(?:all?erg(?:i|y|ic)\w*|pantangan|tanpa|jangan (?:pakai|pake|pedas|pedes|kasih)|"
    r"(?:tidak|tak|tdk|gak|ga|nggak|enggak|ngga) *(?:(?:bisa|boleh) makan|pedas|pedes)|"
    r"nasi (?:sedikit|setengah)|dipisah|pisahkan|vegetarian|vegan|intoleran\w*)\b", re.I
)
_ADD = re.compile(
    r"^(?:tolong |mohon )?tambah(?:kan)? (?:alergi (?P<food>.+?)|"
    r"(?P<list>.+?) ke (?:daftar )?alergi(?: saya)?)(?: juga)?$", re.I
)
_QUESTION_START = re.compile(r"^(?:apa(?:kah)?|ada(?:kah)?|menu|boleh(?:kah)?)\b", re.I)
_CANNOT_EAT = r"(?:tidak|tak|tdk|gak|ga|nggak|enggak|ngga) *(?:bisa|boleh) makan"
# "Alergi apa" asks. An allergy or restriction followed by anything else may tell.
_TELLS = re.compile(rf"\b(?:all?erg(?:i|y|ic)\w*|pantangan\w*|intoleran\w*|{_CANNOT_EAT})[\s:]+(?!apa\b)\w", re.I)
_ASKS_ABOUT_SELF = re.compile(rf"^apa(?:kah)?\s+(?:(?:{_PERSON}|ada|punya)\s+)*(?:alergi|{_CANNOT_EAT})\b", re.I)
_BARE_QUESTION = re.compile(rf"(?:(?:{_PERSON}|ada|punya)\s+)*alergi\s+\S+", re.I)
# Match the whole hypothetical so a trailing declaration or warning still reaches review.
_SUBSTITUTION_QUESTION = re.compile(
    r"(?:kalau|kalo|jika|misal(?:nya)?|(?:kalau|kalo) misal(?:nya)?) (?:ada )?alergi"
    rf"(?: (?:{'|'.join(sorted(_ALLERGENS))}))?,? "
    r"(?:(?:bisa|boleh) (?:di)?(?:ganti|tukar)(?: (?:lauk|menu)(?: lain)?)?"
    r"|ada (?:lauk |menu )?pengganti|atau (?:tidak|ga|gak) (?:doyan|suka))"
    r"(?: (?:ga|gak|nggak|gitu|ya|kakk?)){0,3}", re.I,
)
_CLAUSE = re.compile(rf",\s*(?=(?:{_PERSON}|tolong|jangan|tanpa|senin|skip|besok) )", re.I)
_FOOD_NAME = re.compile(rf"\b(?:{'|'.join(sorted(_ALLERGENS))})\b", re.I)
_OTHER_REQUEST = re.compile(r"^(?:tolong|senin|skip|besok)\b", re.I)


def _only_asks(sentence: str, punctuation: str) -> bool:
    """Whether a sentence is a question that states no allergy of its own."""
    if _SUBSTITUTION_QUESTION.fullmatch(_GREETING.sub("", sentence)):
        return True
    if punctuation != "?" and not _QUESTION_START.match(sentence):
        return False
    # "Saya alergi telur?" only asks. "Saya alergi telur, aman?" also tells.
    if punctuation == "?" and _BARE_QUESTION.fullmatch(sentence):
        return True
    return not any(_TELLS.search(clause) and not _ASKS_ABOUT_SELF.match(clause) for clause in re.split(r",\s*", sentence))


def review_dietary(turns_text: str) -> dict:
    """WhatsApp evidence only. Never use the message as saved kitchen instructions."""
    evidence, declarations = [], []
    for sentence, punctuation in _SENTENCE.findall(turns_text):
        sentence = " ".join(sentence.split())
        if _only_asks(sentence, punctuation):
            continue
        # Separate unrelated requests without splitting comma-separated foods.
        told = False
        chunks = _CLAUSE.split(sentence)
        for position, chunk in enumerate(chunks, 1):
            # What follows an allergy may describe it: "saya alergi udang, saya sampai sesak napas".
            follows = told and not _OTHER_REQUEST.match(chunk)
            # "Bukan cuma udang, kepiting juga" only makes sense after an allergy, and then it matters.
            adds = evidence and (_CORRECTION_PREFIX.match(chunk.casefold()) or (punctuation != "?" and _FOOD_NAME.search(chunk)))
            if not (follows or adds or _DIET.search(chunk)):
                continue
            told = True
            # Without its question mark, "telur aman?" would read as a statement.
            evidence.append(chunk + "?" if punctuation == "?" and position == len(chunks) else chunk)
            normalized = _GREETING.sub("", chunk.casefold())
            normalized = re.sub(r"\bsudah tidak alergi\b", "tidak alergi", normalized)
            added = _ADD.fullmatch(normalized)
            if added:
                normalized = "alergi " + (added["food"] or added["list"])
            declarations.append(normalized)
    result = extract_dietary_allergens("\n".join(declarations))
    return {"dietary_notes": "\n".join(evidence) or None, "allergens": result["allergens"]}
