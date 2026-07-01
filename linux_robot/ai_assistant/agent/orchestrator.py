import os
import sys

# 将项目根目录及 llm_engine 目录加入 sys.path，与 web_ui/main.py 保持一致
_project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if _project_root not in sys.path:
    sys.path.insert(0, _project_root)

_llm_engine_dir = os.path.join(_project_root, "prompt_engineer", "2.2模块")
if _llm_engine_dir not in sys.path:
    sys.path.insert(0, _llm_engine_dir)

from llm_engine import (  # noqa: E402
    analyze_intent_and_context,
    _generate_answer,
    _generate_command,
    _generate_explanation,
)
from web_ui.translator import analyze_terminal_output  # noqa: E402

try:
    from security.safety_guard import is_safe
except ImportError:
    from safety_guard import is_safe  # noqa: E402

from agent.models import (  # noqa: E402
    AgentRequest,
    AgentResponse,
    IntentResult,
    IntentType,
    ResponseType,
)

_INTENT_TO_TOOL = {
    IntentType.EXECUTE: "shell",
    IntentType.EXPLAIN: "explain",
    IntentType.QUESTION: "qa",
    IntentType.PLUGIN: "plugin",
    IntentType.CLARIFY: "clarify",
}


class AgentOrchestrator:
    """Agent 编排器：串联意图识别 → 命令生成 → 安全校验 → 结果封装（执行由 UI 层负责）。"""

    @staticmethod
    def _last_command_from_history(history: list) -> str:
        for record in reversed(history or []):
            if record.get("role") == "assistant" and record.get("command"):
                return record["command"]
        return ""

    def _generate_by_intent(self, intent_result: IntentResult, request: AgentRequest) -> str:
        """按意图调用 llm_engine 底层函数，避免 generate_command 重复做意图识别。"""
        query = intent_result.refined_query

        if intent_result.intent == IntentType.EXECUTE:
            return _generate_command(query, request.env)
        if intent_result.intent == IntentType.EXPLAIN:
            return _generate_explanation(query)
        if intent_result.intent == IntentType.QUESTION:
            context = self._last_command_from_history(request.history)
            return _generate_answer(query, context)
        return "抱歉，我无法理解您的需求。"

    def _map_intent(self, raw: dict, fallback_input: str) -> IntentResult:
        intent_str = raw.get("intent", "irrelevant")
        try:
            intent_type = IntentType(intent_str)
        except ValueError:
            intent_type = IntentType.IRRELEVANT

        return IntentResult(
            intent=intent_type,
            refined_query=raw.get("refined_query", fallback_input),
            need_context=raw.get("need_context", False),
            suggested_tool=_INTENT_TO_TOOL.get(intent_type),
        )

    def run(self, request: AgentRequest) -> AgentResponse:
        # --- Layer 1: 意图识别 ---
        raw_intent = analyze_intent_and_context(request.user_input, request.history)

        if "error" in raw_intent:
            error_text = f"echo AI服务错误: {raw_intent['error']}"
            analysis = analyze_terminal_output("意图解析阶段", error_text)
            return AgentResponse(
                type=ResponseType.ERROR,
                message=analysis,
                success=False,
            )

        intent_result = self._map_intent(raw_intent, request.user_input)

        if intent_result.intent == IntentType.IRRELEVANT:
            return AgentResponse(
                type=ResponseType.REJECTED,
                message="抱歉，我只能回答与 Linux 命令相关的问题。",
                success=False,
            )

        # --- Layer 2: 按意图调用底层生成函数（仅一次意图识别） ---
        response = self._generate_by_intent(intent_result, request)

        # --- Layer 3: 结果封装 ---

        if response.startswith("❓"):
            return AgentResponse(
                type=ResponseType.CLARIFICATION,
                message=response.lstrip("❓").strip(),
                success=True,
            )

        if (
            response.startswith("echo 命令生成失败")
            or response.startswith("echo AI服务错误")
            or "抱歉" in response
        ):
            analysis = analyze_terminal_output("意图解析阶段", response)
            return AgentResponse(
                type=ResponseType.ERROR,
                message=analysis,
                success=False,
            )

        if intent_result.intent == IntentType.EXECUTE:
            is_cmd_safe, danger_reasons = is_safe(response)

            if not is_cmd_safe:
                return AgentResponse(
                    type=ResponseType.COMMAND_RESULT,
                    message="检测到高危操作，需要用户确认后方可执行。",
                    command=response,
                    requires_confirmation=True,
                    danger_reasons=danger_reasons,
                    success=False,
                )

            # 安全命令：仅返回待执行命令，由 UI 层做环境拦截并调用 _execute_and_display
            return AgentResponse(
                type=ResponseType.COMMAND_RESULT,
                command=response,
                success=True,
            )

        if intent_result.intent == IntentType.EXPLAIN:
            return AgentResponse(
                type=ResponseType.EXPLANATION,
                message=response,
                success=True,
            )

        if intent_result.intent == IntentType.QUESTION:
            return AgentResponse(
                type=ResponseType.ANSWER,
                message=response,
                success=True,
            )

        return AgentResponse(
            type=ResponseType.ERROR,
            message="抱歉，我无法理解您的需求。",
            success=False,
        )
