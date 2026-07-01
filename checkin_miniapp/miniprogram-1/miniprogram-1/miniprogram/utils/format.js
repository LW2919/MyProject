const TREE_STAGES = ['种子', '嫩芽', '小树苗', '成长树', '开花树', '共振大树']
const TREE_ICONS = ['🌰', '🌱', '🌿', '🌳', '🌸', '✨🌳✨']

// 树种配置（与 tree_catalog 数据库一致）
const TREE_TYPES = {
  oak: { name: '橡树', icon: '🌳', stages: ['🌰', '🌱', '🌿', '🌳', '🌸', '✨🌳✨'] },
  maple: { name: '枫树', icon: '🍁', stages: ['🌰', '🌱', '🌿', '🍁', '🌸', '✨🍁✨'] },
  cherry: { name: '樱花树', icon: '🌸', stages: ['🌰', '🌱', '🌿', '🌸', '🌺', '✨🌸✨'] },
  pine: { name: '松树', icon: '🌲', stages: ['🌰', '🌱', '🌿', '🌲', '🎄', '✨🌲✨'] }
}

function getTreeStageName(level) {
  return TREE_STAGES[Number(level) || 0] || '成长中'
}

function getTreeIcon(level) {
  return TREE_ICONS[Number(level) || 0] || '🌳'
}

function getTreeIconByType(treeType) {
  const tree = TREE_TYPES[treeType] || TREE_TYPES.oak
  return tree.icon
}

function getTreeNameByType(treeType) {
  const tree = TREE_TYPES[treeType] || TREE_TYPES.oak
  return tree.name
}

function getTreeStageIcon(treeType, level) {
  const tree = TREE_TYPES[treeType] || TREE_TYPES.oak
  return tree.stages[Number(level) || 0] || tree.icon
}

/** 本地静态资源：树种 + 生长阶段图片路径 */
function getTreeImagePath(treeType, level) {
  const type = TREE_TYPES[treeType] ? treeType : 'oak'
  const stage = Math.min(5, Math.max(0, Number(level) || 0))
  return `/images/trees/${type}/stage-${stage}.png`
}

/** 图鉴列表缩略图（默认使用成熟阶段） */
function getTreeCoverImagePath(treeType) {
  return getTreeImagePath(treeType, 5)
}

function getPunishLabel(mode) {
  if (mode === 'mild') return { text: '温和模式', icon: '🌿' }
  // 公益模式：数据库层 hard/donate，UI 层 donation
  if (mode === 'donate' || mode === 'donation' || mode === 'hard') return { text: '公益模式', icon: '❤️' }
  // 大冒险模式：数据库层 fun/dare，UI 层 dare
  if (mode === 'fun' || mode === 'dare') return { text: '大冒险模式', icon: '🎲' }
  // 未知值默认显示温和模式（而非娱乐模式）
  return { text: '温和模式', icon: '🌿' }
}

function calcGroupDays(createdAt) {
  if (!createdAt) return 0
  const diff = Date.now() - new Date(createdAt).getTime()
  return Math.max(0, Math.floor(diff / 86400000))
}

function formatRelativeTime(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min}分钟前`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}小时前`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}天前`
  return String(iso).slice(0, 10)
}

function getMessageIcon(type) {
  const map = {
    supervision: '📷',
    punishment: '🎲',
    praise: '❤️',
    join_request: '👥',
    join_approved: '✅',
    join_rejected: '❌',
    tree_mature: '🌳',
    member_removed: '⚠️',
    leader_transferred: '👑'
  }
  return map[type] || '📢'
}

function getCheckinTimeDisplay(group) {
  const type = group.checkinType || 'button'
  const range = group.checkinTimeRange
  if (type === 'button' && range && range.start && range.end) {
    const { start, end } = range
    if (start === '00:00' && end === '23:59') return { label: '截止时间', value: '23:59' }
    return { label: '打卡时段', value: `${start}-${end}` }
  }
  if (type === 'text' || type === 'photo') return { label: '提交时限', value: '今日 23:59' }
  return { label: '截止时间', value: '23:59' }
}

function buildHabitDesc(group, fallback) {
  const requirement = String(group.checkinRequirement || '').trim()
  return requirement || fallback
}

function buildHabitsFromGroup(group) {
  const type = group.checkinType || 'button'
  const range = group.checkinTimeRange
  const timeStr = range ? `${range.start}-${range.end}` : ''
  if (type === 'photo') {
    return [{ id: 1, name: '拍照打卡', type: 'photo', timeRange: timeStr, desc: buildHabitDesc(group, '需上传打卡照片'), completed: false }]
  }
  if (type === 'text') {
    const minLength = group.textCheckinMinLength || 20
    return [{ id: 1, name: '文字打卡', type: 'text', timeRange: timeStr, minLength, textContent: '', desc: buildHabitDesc(group, `请提交至少 ${minLength} 字的文字内容`), completed: false }]
  }
  return [{ id: 1, name: '今日打卡', type: 'button', timeRange: timeStr, desc: buildHabitDesc(group, timeStr ? `请在 ${timeStr} 内完成打卡` : '点击立即完成今日打卡'), completed: false }]
}

function mapDiscoverGroup(g) {
  const punish = getPunishLabel(g.punishMode)
  const tags = (g.tags || []).map((t) => (String(t).startsWith('#') ? t : `#${t}`))
  return {
    id: g.groupId,
    groupId: g.groupId,
    name: g.groupName || g.name,
    icon: g.icon || '🌳',
    treeStage: g.treeStatus || getTreeStageName(g.treeLevel || 0),
    tags,
    memberCount: g.memberCount || 0,
    maxMembers: g.maxMembers || 8,
    punishment: punish.text,
    punishmentIcon: punish.icon,
    days: calcGroupDays(g.createdAt),
    joinType: '公开',
    punishMode: g.punishMode,
    treeLevel: g.treeLevel || 0,
    createdAt: g.createdAt || ''
  }
}

function mapPunishModeFromUi(mode) {
  // UI 层 → 数据库层
  if (mode === 'dare' || mode === 'fun') return 'fun'
  if (mode === 'donate' || mode === 'donation' || mode === 'hard') return 'hard'
  if (mode === 'mild') return 'mild'
  return 'mild'
}

function mapPunishModeToUi(mode) {
  // 数据库层 → UI 层
  if (mode === 'fun' || mode === 'dare') return 'dare'
  if (mode === 'hard' || mode === 'donate' || mode === 'donation') return 'donation'
  return 'mild'
}

module.exports = {
  getTreeStageName,
  getTreeIcon,
  getTreeIconByType,
  getTreeNameByType,
  getTreeStageIcon,
  getTreeImagePath,
  getTreeCoverImagePath,
  getPunishLabel,
  calcGroupDays,
  formatRelativeTime,
  getMessageIcon,
  getCheckinTimeDisplay,
  buildHabitsFromGroup,
  mapDiscoverGroup,
  mapPunishModeFromUi,
  mapPunishModeToUi
}
