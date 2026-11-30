"""AI agent that writes a new coding problem.

Gemini writes the statement, a Python reference solution and test INPUTS.
We never trust the model's expected outputs: the backend runs the reference
solution to compute them, and sends any failure back to the model for a retry.
"""

import json
import re
from typing import Literal, TypedDict

from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

from backend.app.core.config import settings
from backend.app.services.code_runner import compute_expected
from backend.app.services.problem_bank import VISIBLE_CASES, make_starter

MAX_ATTEMPTS = 3


class ExampleOut(BaseModel):
    input: str
    output: str
    explanation: str


class GeneratedProblem(BaseModel):
    title: str
    difficulty: Literal["Easy", "Medium", "Hard"]
    tags: list[str]
    description: str                 # markdown-lite: **bold**, `code`
    examples: list[ExampleOut]       # 2 examples shown to the candidate
    constraints: list[str]
    function_name: str               # camelCase identifier
    params: list[str]                # parameter names, in order
    reference_solution_python: str   # `class Solution:` with the method, correct and efficient
    test_inputs_json: str            # JSON array; each item is the list of arguments for one call
    order_matters: bool              # False if any ordering of the answer is acceptable


class CodingState(TypedDict, total=False):
    topic: str
    difficulty: str
    attempt: int
    feedback: str
    draft: dict
    problem: dict
    error: str


def _llm():
    return ChatGoogleGenerativeAI(
        model=settings.gemini_model, google_api_key=settings.gemini_api_key, timeout=90
    )


def generate_node(state: CodingState):
    retry = (
        f"\nYour previous attempt was rejected: {state['feedback']}\nFix it.\n"
        if state.get("feedback") else ""
    )
    draft = _llm().with_structured_output(GeneratedProblem).invoke(
        f"Write ONE original LeetCode-style coding interview problem.\n"
        f"Topic: {state['topic']}. Difficulty: {state['difficulty']}.\n"
        "Rules:\n"
        "- Arguments and return value must be plain JSON types (numbers, strings, booleans, "
        "lists, lists of lists). No linked lists, trees or classes.\n"
        "- Exactly one correct answer per input (or set order_matters=false if only ordering varies).\n"
        "- function_name is camelCase; params are valid identifiers.\n"
        "- reference_solution_python defines `class Solution:` with that method, and is correct.\n"
        "- test_inputs_json: JSON array of 8 to 12 argument lists: 3 simple samples first, then "
        "edge cases (empty/minimal/duplicates/negatives), and 1-2 larger inputs (up to ~200 "
        "elements).\n"
        "- Examples must match what the reference solution returns.\n" + retry
    )
    return {"draft": draft.model_dump(), "attempt": state.get("attempt", 0) + 1}


def validate_node(state: CodingState):
    d = state["draft"]
    try:
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", d["function_name"]):
            raise ValueError("function_name is not a valid identifier")
        if not all(re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", p) for p in d["params"]):
            raise ValueError("params must be valid identifiers")
        inputs = json.loads(d["test_inputs_json"])
        if not isinstance(inputs, list) or len(inputs) < 6:
            raise ValueError("need at least 6 test inputs")
        if not all(isinstance(a, list) and len(a) == len(d["params"]) for a in inputs):
            raise ValueError("every test input must be a list with one value per param")
        expected = compute_expected(d["reference_solution_python"], d["function_name"], inputs)
        if len({json.dumps(e, sort_keys=True) for e in expected}) < 2:
            raise ValueError("all expected outputs are identical; tests are too weak")
        if len(d["examples"]) < 1 or not d["description"].strip():
            raise ValueError("missing description or examples")
    except Exception as e:  # noqa: BLE001 - everything here goes back to the model
        return {"error": str(e)[:600], "feedback": str(e)[:600]}

    cases = [{"input": a, "expected": e, "hidden": i >= VISIBLE_CASES}
             for i, (a, e) in enumerate(zip(inputs, expected))]
    return {
        "error": "",
        "problem": {
            "title": d["title"].strip(), "difficulty": d["difficulty"], "tags": d["tags"][:5],
            "description": d["description"], "examples": [x for x in d["examples"]],
            "constraints": d["constraints"], "function_name": d["function_name"],
            "starter_code": make_starter(d["function_name"], d["params"]),
            "test_cases": cases, "compare": "exact" if d["order_matters"] else "unordered_deep",
        },
    }


def route(state: CodingState):
    if not state.get("error"):
        return END
    return END if state.get("attempt", 0) >= MAX_ATTEMPTS else "generate"


graph = StateGraph(CodingState)
graph.add_node("generate", generate_node)
graph.add_node("validate", validate_node)
graph.add_edge(START, "generate")
graph.add_edge("generate", "validate")
graph.add_conditional_edges("validate", route, {END: END, "generate": "generate"})
coding_agent = graph.compile()
