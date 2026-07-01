# /home/liwei/myproject/config.py

# ============ AI-1: DeepSeek 配置 ============
# 职责：意图判断 + 上下文改写（判断是否需要引用历史记录）
# 从环境变量读取API Key，不要硬编码在代码里
import os
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "请将API Key放入环境变量")
DEEPSEEK_API_URL = "https://api.deepseek.com/v1/chat/completions"
DEEPSEEK_MODEL = "deepseek-chat"

# ============ AI-2: SiliconFlow 配置 ============
# 职责：生成最终回复（命令或解释）
SILICONFLOW_API_KEY = os.getenv("SILICONFLOW_API_KEY", "请将SiliconFlow API Key放入环境变量")
SILICONFLOW_API_URL = "https://api.siliconflow.cn/v1/chat/completions"
SILICONFLOW_MODEL = "deepseek-ai/DeepSeek-V3"

# ============ 通用配置 ============
TEMPERATURE = 0.3
MAX_TOKENS = 500
TIMEOUT = 60