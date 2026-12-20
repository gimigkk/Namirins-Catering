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
