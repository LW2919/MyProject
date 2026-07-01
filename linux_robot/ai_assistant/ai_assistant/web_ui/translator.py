"""
终端结果翻译器,将终端结果进行解释，帮助用户理解命令的执行结果，尤其是当结果比较复杂或者包含技术细节时。这个模块会调用大模型来生成通俗易懂的解释，适合不懂技术的普通用户阅读。
"""
# /home/gxh/ai_assistant/web_ui/translator.py

import os
import sys

# 1. 动态设置项目根目录 (/home/gxh/ai_assistant)
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if project_root not in sys.path:
    sys.path.insert(0, project_root)  # 插入到最前面，优先级最高

# 2. 从 prompt_engineer 目录下的 clients.py 导入函数
try:
    from prompt_engineer.clients import call_siliconflow
except ImportError as e:
    print(f"警告: 无法导入 call_siliconflow，详细报错: {e}")

# ... 下面的 OUTPUT_ANALYSIS_PROMPT 和 analyze_terminal_output 保持不变 ...

# 翻译器的专属 Prompt
OUTPUT_ANALYSIS_PROMPT = """
你是一个 Linux 专家助手，专门负责将技术报错翻译成大白话。
当前情况：{command}  (若为“意图解析阶段”代表命令生成失败)
原始结果/报错：{raw_output}

请按以下逻辑处理：
1. **如果是 API/网络超时**：告诉用户“服务器正忙，请稍后再试”，并建议尝试更简短的描述。
2. **如果是 JSON 解析失败**：说明“指令生成有些混乱”，请用户换个说法重新描述需求。
3. **如果是权限不足**：明确告知“需要管理员权限”，并建议用户在需求中加入“sudo”。
4. **如果是成功结果**：维持原有的总结功能。

必须输出 JSON 格式：{{"analysis": "翻译后的建议"}}
"""
def analyze_terminal_output(command: str, raw_output: str) -> str:
    """接收终端原始输出，调用AI生成大白话解析"""
    if not raw_output or raw_output.strip() == "":
        return "执行成功，系统未返回特殊信息。"
        
    # 截取前 30 行给大模型，防止输出过长导致 token 超出
    truncated_output = "\n".join(raw_output.splitlines()[:30])
    
    # 将命令和结果填入 Prompt
    system_prompt = OUTPUT_ANALYSIS_PROMPT.format(command=command, raw_output=truncated_output)
    user_message = "请解析以上终端结果。"
    
    try:
        result = call_siliconflow(system_prompt, user_message)
        # 解析返回的 JSON
        if "analysis" in result:
            return result["analysis"]
        elif "error" in result:
            return f"解析失败：{result['error']}"
        else:
            return "解析完成，但未能提取出有效易懂的信息。"
    except Exception as e:
        return f"调用AI解析异常：{str(e)}"