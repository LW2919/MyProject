# /home/liwei/myproject/modules/llm_engine.py

from prompt_engineer.prompts import (
    INTENT_SYSTEM_PROMPT,
    COMMAND_SYSTEM_PROMPT,
    EXPLAIN_SYSTEM_PROMPT,
    QUESTION_SYSTEM_PROMPT
)
from prompt_engineer.clients import call_deepseek, call_siliconflow
from datetime import datetime

# ============================================
# 在内存中维护会话历史
# ============================================

_session_history = []
MAX_HISTORY = 20


# ============================================
# 历史记录管理函数
# ============================================

def _add_to_history(role: str, content: str = "", command: str = "", explanation: str = ""):
    """添加一条记录到会话历史"""
    global _session_history
    
    _session_history.append({
        "role": role,
        "content": content,
        "command": command,
        "explanation": explanation,
        "timestamp": datetime.now().isoformat()
    })
    
    if len(_session_history) > MAX_HISTORY:
        _session_history = _session_history[-MAX_HISTORY:]


def _get_history_for_ai(n: int = 5) -> str:
    """获取历史记录，格式化成 AI 能理解的文本"""
    global _session_history
    
    if not _session_history:
        return "暂无历史记录"
    
    recent = _session_history[-n*2:] if len(_session_history) > n*2 else _session_history
    
    lines = []
    for record in recent:
        if record["role"] == "user":
            lines.append(f"用户: {record['content']}")
        elif record["role"] == "assistant" and record["command"]:
            lines.append(f"助手(命令): {record['command']}")
        elif record["role"] == "assistant" and record["explanation"]:
            lines.append(f"助手(解释): {record['explanation'][:100]}...")
    
    return "\n".join(lines)


def show_history():
    """显示当前会话历史（调试用）"""
    global _session_history
    print("\n" + "=" * 50)
    print("当前会话历史:")
    if not _session_history:
        print("  暂无历史记录")
    else:
        for i, record in enumerate(_session_history):
            if record["role"] == "user":
                print(f"  {i+1}. 用户: {record['content']}")
            else:
                if record["command"]:
                    print(f"  {i+1}. 助手: {record['command']}")
                elif record["explanation"]:
                    exp = record['explanation'][:50] + "..." if len(record['explanation']) > 50 else record['explanation']
                    print(f"  {i+1}. 助手: {exp}")
    print("=" * 50)


def _clear_history():
    """清空会话历史"""
    global _session_history
    _session_history = []
    print("[会话] 历史已清空")


def _format_history_list(history: list) -> str:
    """格式化外部传入的历史列表"""
    if not history:
        return "暂无历史记录"
    
    lines = []
    for record in history:
        if record.get("role") == "user":
            lines.append(f"用户: {record.get('content', '')}")
        else:
            cmd = record.get("command", "")
            if cmd:
                lines.append(f"助手(命令): {cmd}")
    return "\n".join(lines)


# ============================================
# AI-1: 意图判断 + 上下文改写（使用 DeepSeek）
# ============================================

def analyze_intent_and_context(user_input: str, history: list = None) -> dict:
    """
    判断用户意图，并决定是否需要引用历史记录
    使用：DeepSeek (AI-1)
    
    返回: {
        "intent": "execute|explain|question|irrelevant",
        "need_context": true/false,
        "refined_query": "改写后的问题"
    }
    """
    if history is not None:
        history_text = _format_history_list(history)
    else:
        history_text = _get_history_for_ai(5)
    
    user_message = f"""
[历史对话]
{history_text}

[当前用户输入]
{user_input}

请判断意图，如果需要引用历史（如"它"、"那个"、"重启"等指代词），请设置 need_context=true 并改写 refined_query。
"""
    
    result = call_deepseek(INTENT_SYSTEM_PROMPT, user_message)
    
    # 确保返回的字段完整
    if "intent" not in result:
        result["intent"] = "irrelevant"
    if "need_context" not in result:
        result["need_context"] = False
    if "refined_query" not in result:
        result["refined_query"] = user_input
    
    print(f"  [AI-1] 意图: {result['intent']}, 需要上下文: {result['need_context']}")
    if result['refined_query'] != user_input:
        print(f"  [AI-1] 改写: {result['refined_query']}")
    
    return result


# ============================================
# AI-2: 生成最终回复（使用 SiliconFlow）
# ============================================

def _generate_command(query: str, env: dict) -> str:
    """生成 Linux 命令"""
    system_prompt = COMMAND_SYSTEM_PROMPT.format(
        cwd=env.get("cwd", "/home/user"),
        os=env.get("os", "Linux")
    )
    
    result = call_siliconflow(system_prompt, query)
    
    if "error" in result:
        return f"echo 命令生成失败: {result['error']}"
    
    # 检查是否是询问（歧义处理）
    if "ask" in result:
        return f"❓ {result['ask']}"
    
    command = result.get("command", "")
    if not command:
        return "❓ 请更详细地描述您的需求"
    
    return command.strip()


def _generate_explanation(query: str) -> str:
    """解释 Linux 命令"""
    result = call_siliconflow(EXPLAIN_SYSTEM_PROMPT, query)
    
    if "error" in result:
        return f"解释生成失败: {result['error']}"
    
    explanation = result.get("explanation", "无法解释")
    return explanation.replace('\\n', '\n').replace('\\t', ' ')


def _generate_answer(query: str, context: str = "") -> str:
    """回答咨询问题"""
    if context:
        full_question = f"之前的命令是：{context}\n\n用户问题：{query}"
    else:
        full_question = query
    
    result = call_siliconflow(QUESTION_SYSTEM_PROMPT, full_question)
    
    if "error" in result:
        return f"抱歉，无法回答：{result['error']}"
    
    answer = result.get("answer", "抱歉，我无法回答这个问题")
    return answer.replace('\\n', '\n').replace('\\t', ' ')


# ============================================
# 主入口函数
# ============================================

def generate_command(user_input: str, env: dict, history: list = None) -> str:
    """
    主入口函数：处理用户输入，返回命令或解释
    流程：AI-1 (意图+上下文) → AI-2 (生成回复)
    """
    global _session_history
    
    print(f"\n[用户] {user_input}")
    
    # ========== 步骤1：调用 AI-1 判断意图和上下文 ==========
    intent_info = analyze_intent_and_context(user_input, history=history)
    if "error" in intent_info:
        return f"echo AI服务错误: {intent_info['error']}"
    
    intent = intent_info.get("intent")
    refined_query = intent_info.get("refined_query", user_input)
    
    # ========== 步骤2：根据意图调用 AI-2 生成回复 ==========
    
    # 2.1 无关内容：直接拒绝
    if intent == "irrelevant":
        return "抱歉，我只能回答与 Linux 命令相关的问题。"
    
    # 2.2 执行模式：生成命令
    if intent == "execute":
        result = _generate_command(refined_query, env)
        
        # 保存历史
        _add_to_history("user", user_input, "", "")
        if result.startswith("❓"):
            _add_to_history("assistant", "", result, "")
        else:
            _add_to_history("assistant", "", result, "")
        
        print(f"  [AI-2] 命令: {result[:80]}...")
        return result
    
    # 2.3 解释模式：解释命令
    elif intent == "explain":
        result = _generate_explanation(refined_query)
        
        _add_to_history("user", user_input, "", "")
        _add_to_history("assistant", "", "", result)
        
        print(f"  [AI-2] 解释: {result[:80]}...")
        return result
    
    # 2.4 问答模式：回答问题
    elif intent == "question":
        # 获取上下文（上一轮的命令）
        context = ""
        if len(_session_history) >= 2:
            for record in reversed(_session_history):
                if record["role"] == "assistant" and record["command"]:
                    context = record["command"]
                    break
        
        result = _generate_answer(refined_query, context)
        
        _add_to_history("user", user_input, "", "")
        _add_to_history("assistant", "", "", result)
        
        print(f"  [AI-2] 回答: {result[:80]}...")
        return result
    
    else:
        return "抱歉，我无法理解您的需求。"


def explain_command(cmd: str) -> str:
    """解释 Linux 命令（独立调用）"""
    result = _generate_explanation(f"解释这个命令: {cmd}")
    
    _add_to_history("user", f"解释命令: {cmd}", "", "")
    _add_to_history("assistant", "", "", result)
    
    return result