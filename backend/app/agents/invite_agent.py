from typing import TypedDict

from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.graph import END, START, StateGraph

from backend.app.core.config import settings
from backend.app.services.email_service import send_email


class InviteState(TypedDict):  # the shared notebook
    interview_title: str
    job_role: str
    interview_id: int
    candidates: list[dict]  # each has: email, access_code, when
    intro: str
    sent: list[str]
    failed: list[str]


def write_node(state: InviteState):
    llm = ChatGoogleGenerativeAI(
        model=settings.gemini_model, google_api_key=settings.gemini_api_key, timeout=60
    )
    reply = llm.invoke(
        f"Write a warm, professional 2-sentence invitation to an AI interview for "
        f"a {state['job_role']} role called '{state['interview_title']}'. "
        "Do not include dates, codes, a greeting line or a sign-off."
    )
    return {"intro": str(reply.text).strip()}


def send_node(state: InviteState):
    sent, failed = [], []
    for c in state["candidates"]:
        body = (
            f"Hello,\n\n{state['intro']}\n\n"
            f"Date and time: {c['when']}\n"
            f"Interview ID: {state['interview_id']}\n"
            f"Access code: {c['access_code']}\n\n"
            f"Open this link at the start time (it fills in your ID and code):\n"
            f"{settings.frontend_url.rstrip('/')}/candidate?id={state['interview_id']}&code={c['access_code']}\n\n"
            "Use a laptop with a stable connection and a modern browser. The session runs in full "
            "screen and is monitored: switching tabs, leaving full screen or pasting text is "
            "recorded, and repeated violations end the session. A coding round may follow the "
            "interview.\n\nGood luck!\nInterviewIQ"
        )
        try:
            send_email(c["email"], f"Interview invitation: {state['interview_title']}", body)
            sent.append(c["email"])
        except Exception as e:
            print(f"EMAIL FAILED for {c['email']}: {e}")
            failed.append(c["email"])
    return {"sent": sent, "failed": failed}


graph = StateGraph(InviteState)
graph.add_node("write", write_node)
graph.add_node("send", send_node)
graph.add_edge(START, "write")
graph.add_edge("write", "send")
graph.add_edge("send", END)
invite_agent = graph.compile()