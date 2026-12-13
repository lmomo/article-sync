export interface AiModelPreset {
  id: string
  name: string
  hint: string
}

export interface AiProviderPreset {
  id: string
  name: string
  region: 'domestic' | 'aggregator' | 'local' | 'global'
  badge: string
  baseUrl: string
  keyUrl: string
  description: string
  models: AiModelPreset[]
  customModelHint?: string
  allowEmptyKey?: boolean
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek（深度求索）',
    region: 'domestic',
    badge: '国产推荐',
    baseUrl: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    description: '中文技术写作与改写性价比极高，稳定兼容 OpenAI 协议',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek-V3 (deepseek-chat)', hint: '综合最强·速度快·推荐' },
      { id: 'deepseek-reasoner', name: 'DeepSeek-R1 (deepseek-reasoner)', hint: '深度思考·逻辑润色' },
    ],
  },
  {
    id: 'qwen',
    name: '通义千问（阿里云百炼）',
    region: 'domestic',
    badge: '国产推荐',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1',
    description: '阿里云百炼官方接口，中文润色、摘要与小红书文案表现优秀',
    models: [
      { id: 'qwen-plus', name: 'Qwen-Plus', hint: '均衡高性价比·推荐' },
      { id: 'qwen-max', name: 'Qwen-Max', hint: '旗舰中文创作能力' },
      { id: 'qwen-turbo', name: 'Qwen-Turbo', hint: '极速响应·低成本' },
      { id: 'qwen3-235b-a22b', name: 'Qwen3-235B', hint: '新一代开源旗舰' },
    ],
  },
  {
    id: 'doubao',
    name: '豆包（字节火山方舟）',
    region: 'domestic',
    badge: '网感极佳',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    keyUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    description: '字节跳动火山方舟，尤其擅长小红书/爆款标题/口语化改写',
    models: [
      { id: 'doubao-1-5-pro-32k-250115', name: '豆包 1.5 Pro 32K', hint: '中文网感好·推荐' },
      { id: 'doubao-1-5-lite-32k-250115', name: '豆包 1.5 Lite 32K', hint: '高性价比快速版' },
      { id: 'doubao-seed-1-6-250615', name: 'Doubao Seed 1.6', hint: '新版多能力模型' },
    ],
    customModelHint: '如使用火山方舟推理接入点，可直接在下方填写 ep-xxxxxxxx 作为模型 ID',
  },
  {
    id: 'zhipu',
    name: '智谱清言（GLM）',
    region: 'domestic',
    badge: '国产大厂',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    description: '智谱开放平台，GLM-4-Flash 免费额度友好，GLM-4-Plus 质量稳健',
    models: [
      { id: 'glm-4-plus', name: 'GLM-4-Plus', hint: '高智能旗舰' },
      { id: 'glm-4-air', name: 'GLM-4-Air', hint: '性价比均衡' },
      { id: 'glm-4-flash', name: 'GLM-4-Flash', hint: '极速·常驻免费额度' },
    ],
  },
  {
    id: 'kimi',
    name: 'Kimi（月之暗面）',
    region: 'domestic',
    badge: '长文强项',
    baseUrl: 'https://api.moonshot.cn/v1',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    description: '擅长超长文章理解、提炼结构与去 AI 味自然表达',
    models: [
      { id: 'kimi-k2-0711-preview', name: 'Kimi K2', hint: '新一代旗舰·推荐' },
      { id: 'moonshot-v1-32k', name: 'Moonshot V1 32K', hint: '长文稳定' },
      { id: 'moonshot-v1-8k', name: 'Moonshot V1 8K', hint: '轻量快速' },
    ],
  },
  {
    id: 'siliconflow',
    name: '硅基流动（SiliconFlow）',
    region: 'aggregator',
    badge: '国产聚合',
    baseUrl: 'https://api.siliconflow.cn/v1',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    description: '一站式调用 DeepSeek / Qwen / GLM 等国产主流开源模型',
    models: [
      { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek-V3', hint: '写作主力' },
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek-R1', hint: '深度思考' },
      { id: 'Qwen/Qwen2.5-72B-Instruct', name: 'Qwen2.5-72B', hint: '稳定中文输出' },
      { id: 'THUDM/glm-4-9b-chat', name: 'GLM-4-9B (轻量)', hint: '低成本快速' },
    ],
  },
  {
    id: 'hunyuan',
    name: '腾讯混元（Hunyuan）',
    region: 'domestic',
    badge: '国产大厂',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    keyUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    description: '腾讯云官方 OpenAI 兼容接口，中文内容合规度高',
    models: [
      { id: 'hunyuan-turbo', name: 'Hunyuan-Turbo', hint: '旗舰主力' },
      { id: 'hunyuan-standard', name: 'Hunyuan-Standard', hint: '高性价比' },
      { id: 'hunyuan-lite', name: 'Hunyuan-Lite', hint: '免费轻量' },
    ],
  },
  {
    id: 'spark',
    name: '讯飞星火（Spark）',
    region: 'domestic',
    badge: '国产大厂',
    baseUrl: 'https://spark-api-open.xf-yun.com/v1',
    keyUrl: 'https://console.xfyun.cn/services/bmx1',
    description: '科大讯飞星火开放接口，支持中文长文润色与规范排版',
    models: [
      { id: '4.0Ultra', name: 'Spark 4.0 Ultra', hint: '星火旗舰' },
      { id: 'generalv3.5', name: 'Spark Max', hint: '主力均衡' },
      { id: 'lite', name: 'Spark Lite', hint: '免费轻量' },
    ],
  },
  {
    id: 'minimax',
    name: 'MiniMax（海螺）',
    region: 'domestic',
    badge: '国产大厂',
    baseUrl: 'https://api.minimaxi.com/v1',
    keyUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key',
    description: '长上下文与自然口语风格表现出色',
    models: [
      { id: 'MiniMax-Text-01', name: 'MiniMax-Text-01', hint: '超长上下文旗舰' },
      { id: 'abab6.5s-chat', name: 'ABAB 6.5s', hint: '快速响应' },
    ],
  },
  {
    id: 'magpie',
    name: 'Magpie 本地网关',
    region: 'local',
    badge: '本地网关',
    baseUrl: 'http://127.0.0.1:3425/v1',
    keyUrl: 'https://usemagpie.ai',
    description: '统一复用本地多厂商 API / 订阅额度，支持故障转移与协议转换（默认 127.0.0.1:3425）',
    allowEmptyKey: true,
    models: [
      { id: 'deepseek-chat', name: 'deepseek-chat', hint: 'Magpie 路由到 DeepSeek' },
      { id: 'claude-sonnet-4-5', name: 'claude-sonnet-4-5', hint: 'Magpie 路由到 Claude' },
      { id: 'gpt-4o', name: 'gpt-4o', hint: 'Magpie 路由到 OpenAI' },
      { id: 'gemini-2.5-pro', name: 'gemini-2.5-pro', hint: 'Magpie 路由到 Gemini' },
    ],
    customModelHint: '可点击上方「拉取网关可用模型」自动读取你 Magpie 中已配置的全部模型 ID',
  },
  {
    id: 'ollama',
    name: 'Ollama（本机免费）',
    region: 'local',
    badge: '本地隐私',
    baseUrl: 'http://127.0.0.1:11434/v1',
    keyUrl: 'https://ollama.com/',
    description: '完全运行在你自己电脑上的开源模型，无需 Key（可留空）',
    allowEmptyKey: true,
    models: [
      { id: 'qwen2.5:14b', name: 'Qwen2.5 14B', hint: '本机中文推荐' },
      { id: 'deepseek-r1:14b', name: 'DeepSeek-R1 14B', hint: '本机推理' },
      { id: 'qwen3:8b', name: 'Qwen3 8B', hint: '轻量快速' },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter（聚合国际）',
    region: 'global',
    badge: '国际聚合',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    description: '一个 Key 调用 Claude / Gemini / GPT / DeepSeek 等全球模型',
    models: [
      { id: 'anthropic/claude-3.7-sonnet', name: 'Claude 3.7 Sonnet', hint: '英文/技术写作顶级' },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro', hint: '长文综合能力强' },
      { id: 'openai/gpt-4o', name: 'GPT-4o', hint: '均衡通用' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI 官方',
    region: 'global',
    badge: '国际',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    description: 'OpenAI 官方 API',
    models: [
      { id: 'gpt-4o-mini', name: 'GPT-4o mini', hint: '轻量快速' },
      { id: 'gpt-4o', name: 'GPT-4o', hint: '综合旗舰' },
    ],
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    region: 'aggregator',
    badge: '自定义',
    baseUrl: '',
    keyUrl: '',
    description: '支持任意 One-API / New-API 中转站或私有部署兼容接口',
    models: [],
    customModelHint: '请手动输入中转站提供的 Base URL 和模型名称',
  },
]

export function getProviderPreset(id: string): AiProviderPreset | undefined {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id)
}
