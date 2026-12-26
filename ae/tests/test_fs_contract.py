"""Contract 2: the reply agent must understand what fs-api really sends (morning/afternoon)."""
import asyncio

import pytest

from ae_support import OK, fs_turn, plan, script_llm
from app.agent_bot import AgentBotClient
from app.reply_policy import response_context

MENU = {"lunch": "Ayam Bakar + Sayur Asem", "dinner": "Telur Balado + Capcay"}


def test_schedule_question_goes_to_the_owner_because_fs_never_confirms_who_is_asking():
    """The tests below add account_access and pending_skips by hand. fs-api does not send them (TESTING_STRATEGY section 5)."""
    slot = {"handling": "routine", "topics": ["delivery"], "date": "2026-11-29", "session": "lunch"}
    outcome, _ = response_context(slot, fs_turn()["customer_dossier"], context())
    assert outcome.takeover and outcome.gate_reason == "unverified", outcome


def dossier(**changes):
    return {**fs_turn()["customer_dossier"], "account_access": True, "pending_skips": [], **changes}


def context(**changes):
    turn = fs_turn()
    return {**turn["context_doc"], "clock_wib": turn["clock_wib"], **changes}


@pytest.mark.parametrize("topics, meals", [
    (["menu"], {"lunch", "dinner"}), (["lunch"], {"lunch"}), (["dinner"], {"dinner"}), (["menu", "dinner"], {"lunch", "dinner"}),
])
def test_menu_question_is_answered_from_the_fs_menu(topics, meals):
    outcome, facts = response_context({"handling": "routine", "topics": topics}, {}, context())
    assert not outcome.takeover, f"FS sent a full menu but the bot escalated and muted itself: {outcome.gate_reason}"
    assert facts["today_menu"] == {meal: MENU[meal] for meal in meals}


def test_menu_question_reaches_the_customer_end_to_end():
    async def run():
        client = AgentBotClient("https://gateway.test/v1", "test")
        calls = script_llm(client, plan("menu"), "Siang ayam bakar, malam telur balado.", OK)
        turn = fs_turn(turns=[{"role": "user", "content": "menu hari ini apa?", "timestamp": "2026-11-28 07:45:00"}])
        result = await client.respond(turn["turns"], turn["customer_dossier"], context())
        assert result.text == "Siang ayam bakar, malam telur balado." and not result.takeover, result
        assert "Ayam Bakar + Sayur Asem" in calls[1]["messages"][0]["content"], "Generation never saw today's menu"
    asyncio.run(run())


@pytest.mark.parametrize("menu", [
    {"morning": "", "afternoon": "Telur"}, {"morning": "  ", "afternoon": "Telur"}, {"afternoon": "Telur"}, {}, None, "Telur", ["Telur"],
])
def test_missing_morning_menu_goes_to_the_owner_instead_of_being_invented(menu):
    outcome, _ = response_context({"handling": "routine", "topics": ["lunch"]}, {}, context(today_menu=menu))
    assert outcome.takeover and outcome.gate_reason == "missing_menu", outcome


@pytest.mark.parametrize("session, expected", [
    ("lunch", {"lunch": "SCHEDULED"}), ("dinner", {"dinner": "SKIPPED"}), ("both", {"lunch": "SCHEDULED", "dinner": "SKIPPED"}),
])
def test_schedule_question_reads_fs_delivery_sessions(session, expected):
    slot = {"handling": "routine", "topics": ["delivery"], "date": "2026-11-29", "session": session}
    outcome, facts = response_context(slot, dossier(), context())
    assert not outcome.takeover, f"FS sent both slots but the bot escalated: {outcome.gate_reason}"
    assert facts["schedules"] == expected and facts["state"] == "schedule"


@pytest.mark.parametrize("asked, pending, held", [
    ("lunch", "morning", True), ("dinner", "morning", False), ("dinner", "afternoon", True), ("lunch", "afternoon", False),
])
def test_pending_skip_blocks_only_its_own_session(asked, pending, held):
    slot = {"handling": "routine", "topics": ["delivery"], "date": "2026-11-29", "session": asked}
    outcome, _ = response_context(slot, dossier(pending_skips=[{"date": "2026-11-29", "session": pending}]), context())
    assert outcome.takeover is held, f"{asked} asked while a {pending} skip is pending: {outcome.gate_reason}"


def test_upcoming_menu_answers_tomorrow_and_escalates_when_blank():
    upcoming = [
        {"date": "2026-11-28", "morning": "Ayam Bakar", "afternoon": "Telur Balado"},
        {"date": "2026-11-29", "morning": "Chicken Katsu", "afternoon": ""},
    ]
    slot_ok = {"handling": "routine", "topics": ["lunch"], "date": "2026-11-29"}
    outcome, facts = response_context(slot_ok, {}, context(upcoming_menus=upcoming))
    assert not outcome.takeover
    assert facts["menu_date"] == "2026-11-29"
    assert facts["scheduled_menu"] == {"lunch": "Chicken Katsu"}

    slot_blank = {"handling": "routine", "topics": ["dinner"], "date": "2026-11-29"}
    outcome_blank, _ = response_context(slot_blank, {}, context(upcoming_menus=upcoming))
    assert outcome_blank.takeover and outcome_blank.gate_reason == "missing_menu"


def test_custom_skip_cutoffs_control_window():
    custom = {"morning_time": "23:00", "morning_day_offset": -1, "afternoon_time": "14:00", "afternoon_day_offset": 0}
    slot = {"handling": "routine", "topics": ["skip"], "session": "lunch", "date": "2026-11-29"}
    # At 2026-11-28 22:00 WIB -> closed under default 21:00 H-1, OPEN under custom 23:00 H-1
    _, closed_default = response_context(slot, {}, context(clock_wib="2026-11-28T22:00:00+07:00"))
    assert closed_default["windows"]["lunch"] == "closed"
    _, open_custom = response_context(slot, {}, context(clock_wib="2026-11-28T22:00:00+07:00", skip_cutoffs=custom))
    assert open_custom["state"] == "silent"  # open without eligibility evidence
