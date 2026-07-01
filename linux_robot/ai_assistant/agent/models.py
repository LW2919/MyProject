from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, List, Optional


class IntentType(str, Enum):
    EXECUTE = "execute"
    EXPLAIN = "explain"
    QUESTION = "question"
    PLUGIN = "plugin"
    IRRELEVANT = "irrelevant"
    CLARIFY = "clarify"


class ResponseType(str, Enum):
    COMMAND_RESULT = "command_result"
    CLARIFICATION = "clarification"
    EXPLANATION = "explanation"
    ANSWER = "answer"
    PLUGIN_RESULT = "plugin_result"
    REJECTED = "rejected"
    ERROR = "error"


@dataclass
class AgentRequest:
    user_input: str
    user_id: str
    env: dict
    history: list


@dataclass
class IntentResult:
    intent: IntentType
    refined_query: str
    need_context: bool
    suggested_tool: Optional[str] = None


@dataclass
class ToolResult:
    success: bool
    raw_output: str = ""
    command: str = ""
    metadata: Optional[Dict[str, Any]] = None


@dataclass
class AgentResponse:
    type: ResponseType
    message: str
    command: str = ""
    terminal_output: str = ""
    requires_confirmation: bool = False
    danger_reasons: Optional[List[str]] = None
    success: bool = True
