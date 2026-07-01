# /home/liwei/myproject/modules/prompt_engineer/clients.py

import json
import requests
import time
import re
from typing import Dict, Any
import sys

sys.path.append('/home/liwei/myproject')
from config import (
    DEEPSEEK_API_KEY, DEEPSEEK_API_URL, DEEPSEEK_MODEL,
    SILICONFLOW_API_KEY, SILICONFLOW_API_URL, SILICONFLOW_MODEL,
    TEMPERATURE, MAX_TOKENS, TIMEOUT
)

_last_request_time = 0
_REQUEST_INTERVAL = 1


def clean_and_parse_json(text: str) -> Dict[str, Any]:
    """
    清理并解析 AI 返回的 JSON
    处理各种格式问题：单引号、多余文字、markdown标记等
    """
    original_text = text
    
    # 1. 移除 markdown 代码块标记
    text = re.sub(r'^```json\s*', '', text)
    text = re.sub(r'^```\s*', '', text)
    text = re.sub(r'\s*```$', '', text)
    
    # 2. 移除开头的 "json" 字样
    text = re.sub(r'^json\s*', '', text, flags=re.IGNORECASE)
    
    # 3. 找到第一个 { 和最后一个 }
    first_brace = text.find('{')
    last_brace = text.rfind('}')
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        text = text[first_brace:last_brace + 1]
    
    # 4. 替换单引号为双引号
    text = re.sub(r"'([a-zA-Z_][a-zA-Z0-9_]*)':", r'"\1":', text)
    text = re.sub(r": '([^']*)'", r': "\1"', text)
    
    # 5. 尝试解析
    try:
        return json.loads(text)
    # 修改 clients.py 的第 51 行左右
    except json.JSONDecodeError as e:
        # 不要只传 echo，传一个能触发翻译器诊断的信息
        return {"intent": "irrelevant", "error": f"JSON内容格式混乱，无法生成有效指令。原文：{original_text[:50]}"}

def call_deepseek(system_prompt: str, user_message: str) -> Dict[str, Any]:
    """
    调用 DeepSeek API (AI-1)
    职责：意图判断 + 上下文改写
    """
    global _last_request_time
    
    current_time = time.time()
    time_since_last = current_time - _last_request_time
    if time_since_last < _REQUEST_INTERVAL:
        wait_time = _REQUEST_INTERVAL - time_since_last
        time.sleep(wait_time)
    
    headers = {
        "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
        "Content-Type": "application/json"
    }
    
    payload = {
        "model": DEEPSEEK_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message}
        ],
        "temperature": TEMPERATURE,
        "max_tokens": MAX_TOKENS
    }
    
    try:
        response = requests.post(DEEPSEEK_API_URL, headers=headers, json=payload, timeout=TIMEOUT)
        _last_request_time = time.time()
        response.raise_for_status()
        result = response.json()
        content = result["choices"][0]["message"]["content"]
        
        return clean_and_parse_json(content)
        
    except Exception as e:
        print(f"DeepSeek API错误: {e}")
        return {"intent": "irrelevant", "error": str(e)}


def call_siliconflow(system_prompt: str, user_message: str) -> Dict[str, Any]:
    """
    调用 SiliconFlow API (AI-2)
    职责：生成最终回复（命令或解释）
    """
    global _last_request_time
    
    current_time = time.time()
    time_since_last = current_time - _last_request_time
    if time_since_last < _REQUEST_INTERVAL:
        wait_time = _REQUEST_INTERVAL - time_since_last
        time.sleep(wait_time)
    
    headers = {
        "Authorization": f"Bearer {SILICONFLOW_API_KEY}",
        "Content-Type": "application/json"
    }
    
    payload = {
        "model": SILICONFLOW_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message}
        ],
        "temperature": TEMPERATURE,
        "max_tokens": MAX_TOKENS
    }
    
    try:
        response = requests.post(SILICONFLOW_API_URL, headers=headers, json=payload, timeout=TIMEOUT)
        _last_request_time = time.time()
        response.raise_for_status()
        result = response.json()
        content = result["choices"][0]["message"]["content"]
        
        return clean_and_parse_json(content)
        
    except Exception as e:
        print(f"SiliconFlow API错误: {e}")
        return {"command": "", "explanation": "", "error": str(e)}