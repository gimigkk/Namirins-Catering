import pytest

from ds.allergens.allergen_ner import extract_dietary_allergens


@pytest.mark.parametrize(
    ("turns", "allergens"),
    [
        ("Saya alergi udang", ["udang"]),
        ("Aku alergi seafood", ["seafood"]),
        ("Saya alergi kacang", ["kacang"]),
        ("Saya alergi telur", ["telur"]),
        ("Saya alergi susu", ["susu"]),
        ("Saya alergi gluten", ["gluten"]),
        ("Aku alergi sama udang!", ["udang"]),
        ("Saya ALERGI TELUR.", ["telur"]),
        ("Saya alergi udang dan telur", ["udang", "telur"]),
        ("Saya alergi telur. Alergi telur.", ["telur"]),
        ("Saya tidak alergi udang", []),
        ("Aku nggak alergi susu", []),
        ("Saya tidak alergi telur, tapi saya alergi kacang", ["kacang"]),
        ("Saya alergi udang\nRalat, saya tidak alergi udang", []),
        ("Saya alergi udang dan telur\nRalat, bukan udang, tapi gluten", ["telur", "gluten"]),
        ("Saya alergi susu\nRalat, bukan susu, tapi telur", ["telur"]),
        ("Saya tidak alergi udang\nMaaf, saya alergi udang", ["udang"]),
        ("Tolong tanpa pedas, sayur dipisah", []),
        ("Tolong tanpa santan dan susu", []),
        ("Ada udang di menu hari ini?", []),
        ("Teman saya alergi udang", []),
        ("", []),
        ("  Alergi udang, telur, dan susu!\nTolong sayur dipisah.  ", ["udang", "telur", "susu"]),
        ("Alergi udang. Aku gak alergi udang. Alergi telur.", ["telur"]),
        ("Alergi udang. Saya bukan alergi udang.", []),
        ("Aku alergi terhadap udang dan telur; aku tak alergi telur", ["udang"]),
        ("Bukan udang, tapi telur", []),
        ("Alergi udang. Ralat, bukan udang, tapi saya alergi susu.", ["susu"]),
        ("Alergi udang. Ralat, bukan udang.", []),
        ("Alergi telur, tolong tanpa santan dan susu", ["telur"]),
        ("Saya alergi telur?", []),
        ("Mungkin saya alergi telur", []),
        ("Saya alergi santan", []),
        ("Alergi susu dan telur. Ralat, bukan susu atau telur, tapi gluten.", ["susu", "telur"]),
        ("Alergi udang dan telur. Ralat, bukan udang, tapi telur.", ["telur"]),
        ("Saya alergi ikan", ["ikan"]),
        ("Saya alergi cumi", ["cumi"]),
        ("Saya alergi kedelai", ["kedelai"]),
        ("Aku alergi CUMI-CUMI!", ["cumi"]),
        ("Saya alergi cumi dan cumi-cumi", ["cumi"]),
        ("Saya alergi telur, ikan dan kedelai", ["telur", "ikan", "kedelai"]),
        ("Saya alergi ikan dan cumi\nSaya nggak alergi cumi-cumi", ["ikan"]),
        ("Saya alergi cumi dan telur\nRalat, bukan cumi-cumi, tapi kedelai", ["telur", "kedelai"]),
        ("Saya alergi udang, ikan dan telur masih aman.", ["udang"]),
        ("Saya alergi ikan, cumi aman", ["ikan"]),
        ("Saya alergi ikan, cumi-cumi dan telur aman", ["ikan"]),
        ("Ada cumi di menu hari ini?", []),
        ("Saya alergi kacang panjang", []),
        ("Saya alergi ikan asin", []),
        ("Tolong tanpa kedelai", []),
    ],
)
def test_extract_dietary_allergens(turns, allergens):
    assert extract_dietary_allergens(turns) == {"dietary_notes": turns, "allergens": allergens}


@pytest.mark.parametrize("text, notes, labels", [
    ("Senin skip ya, saya alergi telur", "saya alergi telur", ["telur"]),
    ("Senin skip\nTolong tanpa bawang", "Tolong tanpa bawang", []),
    ("Oh iya, tolong tambahkan telur ke daftar alergi saya juga.", "tolong tambahkan telur ke daftar alergi saya juga", ["telur"]),
    ("Saya alergi kepiting", "Saya alergi kepiting", ["kepiting"]),
    ("Saya alergi udang\nSaya sudah tidak alergi udang", "Saya alergi udang\nSaya sudah tidak alergi udang", []),
    ("Aku gabisa makan udang", "Aku gabisa makan udang", []),
    ("Teman saya alergi ikan", "Teman saya alergi ikan", []),
    ("Menu hari ini ada udang?", None, []),
    ("Saya alergi telur?", None, []),
])
def test_review_dietary(text, notes, labels):
    from ds.allergens.allergen_ner import review_dietary
    assert review_dietary(text) == {"dietary_notes": notes, "allergens": labels}


@pytest.mark.parametrize("text, notes, labels", [
    ("Saya alergi kacang, menu hari ini aman ga?", "Saya alergi kacang, menu hari ini aman ga?", ["kacang"]),
    ("Aku alergi kacang menu hari ini aman ga?", "Aku alergi kacang menu hari ini aman ga?", []),
    ("Boleh tanpa udang ga, saya alergi udang", "Boleh tanpa udang ga\nsaya alergi udang", ["udang"]),
    ("Kak saya alergi telur, bisa diganti?", "Kak saya alergi telur, bisa diganti?", ["telur"]),
    ("Apa aja boleh kak, saya alergi udang", "saya alergi udang", ["udang"]),
    ("Apa menu besok, saya alergi udang", "saya alergi udang", ["udang"]),
    ("pantangan saya udang, besok menunya apa?", "pantangan saya udang", []),
    ("Ada alergi kacang kak", "Ada alergi kacang kak", ["kacang"]),
    ("Alergiku kacang", "Alergiku kacang", []),
    ("Gue allergy seafood", "Gue allergy seafood", []),
    ("Saya nggak boleh makan udang", "Saya nggak boleh makan udang", []),
    ("Saya intoleran laktosa", "Saya intoleran laktosa", []),
])
def test_allergy_told_in_everyday_words_reaches_the_admin(text, notes, labels):
    from ds.allergens.allergen_ner import review_dietary
    assert review_dietary(text) == {"dietary_notes": notes, "allergens": labels}, "Without evidence a passive chat never opens a review"


@pytest.mark.parametrize("text", [
    "Kalau saya alergi telur bisa ganti lauk?", "Kalau alergi telur bisa ganti, aku alergi susu?",
    "Kalau alergi berat bisa ganti?", "Aku alergi telur, bisa diganti?",
    "Saya alergi udang, apa lagi kepiting", "Saya alergi kacang, bisa sampai sesak napas", "Saya alergi udang, menu seafood jangan",
    "saya alergi, bisa mati kalau makan udang", "jangan kasih udang, boleh kepiting", "Saya alergi kacang, bisa sampai sesak napas, aman gak?",
    "Saya alergi udang, saya pernah masuk rumah sakit", "Alergi telur, aman gak?", "sy alergi udang, aman kak?", "alergi udang kak, menu besok apa?",
    "aku ga bisa makan udang, ada pengganti?",
    "gw alergi udang, menu besok aman?", "aq alergi susu, bisa ganti?", "Menu besok apa, alergi udang nih",
    "Apa aja yang aman kalau saya alergi udang?", "Saya alergi udang, telur aman?",
])
def test_no_food_warning_or_question_mark_is_cut_from_the_evidence(text):
    from ds.allergens.allergen_ner import review_dietary
    kept = review_dietary(text)["dietary_notes"]
    assert kept and kept.replace("\n", ", ") == text, "The admin would confirm an allergy without what the customer added"


@pytest.mark.parametrize("later", ["eh maksudnya kepiting", "bukan cuma udang, kepiting juga", "bukan udang aja tapi telur juga", "sama telur juga"])
def test_later_food_names_stay_with_the_allergy_they_belong_to(later):
    from ds.allergens.allergen_ner import review_dietary
    assert review_dietary(f"Saya alergi udang\n{later}") == {"dietary_notes": f"Saya alergi udang\n{later}", "allergens": ["udang"]}


@pytest.mark.parametrize("text, allergens", [
    ("Saya alergi udang\nMaaf, bukan udang aja tapi kepiting juga", ["udang"]), ("Saya alergi udang\nsaya tidak alergi udang saja", ["udang"]),
    ("Saya alergi udang\nSaya ga alergi udang aja, tapi kepiting juga", ["udang", "kepiting"]),
    ("Saya tidak alergi udang saja tapi juga alergi telur", ["telur"]), ("saya alergi udang\nsaya bukan alergi udang ya tapi kepiting", ["kepiting"]),
    ("Saya alergi udang\nSaya tidak alergi udang, tapi telur aman", []), ("Saya alergi udang\nSaya tidak alergi udang tapi ga suka", []),
    ("sy alergi udang", ["udang"]), ("gw alergi telur dan susu", ["telur", "susu"]),
])
def test_not_only_and_not_x_but_y_are_understood(text, allergens):
    from ds.allergens.allergen_ner import review_dietary
    assert review_dietary(text)["allergens"] == allergens


@pytest.mark.parametrize("text", [
    "Kalau alergi telur bisa diganti lauk lain ga?", "kak, kalo alergi ikan boleh tukar lauk",
    "Ada lauk pengganti? Misal alergi atau tidak doyan gitu?",
    "Ada menu tanpa udang?", "Apakah saya alergi telur, udang?", "Ada alergi telur?", "Ada alergi apa aja di menu ini?", "Menu hari ini ada kacang",
    "Boleh skip besok?", "Besok skip ya", "Saya makan siang dulu", "🙏", "", "   ", "???", "...",
])
def test_plain_questions_and_small_talk_do_not_open_a_dietary_review(text):
    from ds.allergens.allergen_ner import review_dietary
    assert review_dietary(text) == {"dietary_notes": None, "allergens": []}


@pytest.mark.parametrize("text, allergens", [
    ("Saya alergi berat kacang", ["kacang"]), ("Alergi parah udang", ["udang"]), ("Alergi: kacang", ["kacang"]), ("ALERGI:KACANG", ["kacang"]),
    ("Saya alergi kacang parah", ["kacang"]), ("Saya alergi banget sama kacang", ["kacang"]), ("Saya sangat alergi kacang", ["kacang"]),
    ("Saya alergi kacang (parah banget)", ["kacang"]), ("Saya alergi kacang ya kak", ["kacang"]), ("Halo kak, saya alergi udang", ["udang"]),
    ("Saya ada alergi udang", ["udang"]), ("Aku punya alergi seafood", ["seafood"]), ("Saya memang alergi susu", ["susu"]),
    ("Saya alergi udang sama telur", ["udang", "telur"]), ("Alergi udang, telur sama kacang", ["udang", "telur", "kacang"]),
    ("Alergi udang/cumi", ["udang", "cumi"]), ("Alergi udang + telur & susu", ["udang", "telur", "susu"]),
    ('Saya alergi "kacang" 🥜', ["kacang"]), ("  SaYa   aLeRgI\tUdAnG  ,  TELUR !!!", ["udang", "telur"]),
])
def test_explicit_declaration_is_suggested_completely(text, allergens):
    assert extract_dietary_allergens(text)["allergens"] == allergens, "The admin sees a missing or partial allergen list"


@pytest.mark.parametrize("text, allergens", [
    ("Alergi kacang. Saya tidak alergi berat kacang", ["kacang"]), ("Alergi kacang. Saya tidak sangat alergi kacang", ["kacang"]),
    ("Alergi kacang. Saya ga alergi kacang parah", ["kacang"]), ("Alergi kacang. Saya ga ada alergi kacang kok", []),
    ("Alergi udang. Saya ga alergi udang mentah", ["udang"]), ("Tolong tanpa kacang", []), ("Saya alergi susu sapi", []),
    ("Saya alergi udang, kacang aman ga", ["udang"]), ("Saya alergi udang sama telur aman", ["udang"]),
    ("Alergi udang atau telur", []), ("Budi alergi udang", []), ("Kak Budi alergi udang", []),
])
def test_ambiguous_words_never_add_or_remove_a_label(text, allergens):
    assert extract_dietary_allergens(text)["allergens"] == allergens


HOSTILE = {
    "repeated-word": "alergi " * 50_000, "auxiliary": "saya " + "ada " * 50_000, "list": "alergi " + "udang, " * 50_000,
    "safe-clause": "alergi " + ", a aman b" * 50_000, "correction": "bukan " + "a tapi " * 50_000, "spaces": "alergi" + " " * 100_000 + "x",
    "severity": "alergi " + "parah " * 50_000, "greeting": "halo " * 50_000, "addition": "tambah " * 50_000 + "ke alergi", "question": "saya alergi " * 50_000 + "?",
}


@pytest.mark.parametrize("text", HOSTILE.values(), ids=HOSTILE)
def test_very_long_message_cannot_freeze_ae_api(text):
    from time import perf_counter

    from ds.allergens.allergen_ner import review_dietary
    start = perf_counter()
    extract_dietary_allergens(text)
    review_dietary(text)
    assert perf_counter() - start < 20, "Expected well under a second, so a pattern backtracks more than linearly"


@pytest.mark.parametrize("value", [None, 5, ["alergi udang"]])
def test_non_text_input_is_an_error_not_an_empty_allergy_list(value):
    from ds.allergens.allergen_ner import review_dietary
    for function in (extract_dietary_allergens, review_dietary):
        with pytest.raises((TypeError, AttributeError)):
            function(value)


def test_corrections_apply_in_the_order_they_were_written():
    chat = "Saya alergi udang dan telur\nRalat, bukan udang, tapi ikan\nSaya tidak alergi telur\nSaya alergi telur"
    assert extract_dietary_allergens(chat)["allergens"] == ["ikan", "telur"]
