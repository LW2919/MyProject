const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  CHECKIN_TYPE,
  PUNISH_MODE,
  TREE_STATUS
} = require('./utils')

const TREE_CATALOG = [
  {
    treeType: 'oak',
    name: '橡树',
    icon: '🌳',
    description: '象征坚韧与成长',
    unlockEnergy: 800,
    sortOrder: 1,
    isDefault: true
  },
  {
    treeType: 'maple',
    name: '枫树',
    icon: '🍁',
    description: '象征热情与变化',
    unlockEnergy: 800,
    sortOrder: 2,
    isDefault: false
  },
  {
    treeType: 'cherry',
    name: '樱花树',
    icon: '🌸',
    description: '象征美好与短暂而灿烂',
    unlockEnergy: 1000,
    sortOrder: 3,
    isDefault: false
  },
  {
    treeType: 'pine',
    name: '松树',
    icon: '🌲',
    description: '象征长青与毅力',
    unlockEnergy: 1200,
    sortOrder: 4,
    isDefault: false
  }
]

const DARE_TEMPLATES = [
  { dareId: 'dare_001', content: '在群里发一张搞怪自拍', category: 'social', difficulty: 'easy', isActive: true },
  { dareId: 'dare_002', content: '做20个俯卧撑并拍照', category: 'sport', difficulty: 'medium', isActive: true },
  { dareId: 'dare_003', content: '用方言朗读一段文字发语音', category: 'creative', difficulty: 'easy', isActive: true },
  { dareId: 'dare_004', content: '请组员喝一杯奶茶', category: 'social', difficulty: 'medium', isActive: true },
  { dareId: 'dare_005', content: '发一条公开朋友圈夸组员', category: 'social', difficulty: 'medium', isActive: true },
  { dareId: 'dare_006', content: '做30秒平板支撑并录视频', category: 'sport', difficulty: 'medium', isActive: true },
  { dareId: 'dare_007', content: '写一首打油诗赞美小组', category: 'creative', difficulty: 'easy', isActive: true },
  { dareId: 'dare_008', content: '更换头像24小时', category: 'social', difficulty: 'easy', isActive: true },
  { dareId: 'dare_009', content: '学一种动物叫并发语音', category: 'creative', difficulty: 'easy', isActive: true },
  { dareId: 'dare_010', content: '向一位陌生人说一句早安', category: 'social', difficulty: 'hard', isActive: true }
]

async function seedCollection(db, collectionName, items, uniqueField) {
  const result = { collection: collectionName, inserted: 0, skipped: 0 }

  for (const item of items) {
    const where = uniqueField ? { [uniqueField]: item[uniqueField] } : {}
    const exists = uniqueField
      ? await db.collection(collectionName).where(where).count()
      : { total: 0 }

    if (exists.total > 0) {
      result.skipped += 1
      continue
    }

    await db.collection(collectionName).add({ data: item })
    result.inserted += 1
  }

  return result
}

async function seedTestGroup(db, openid, user) {
  const groupId = 'test-group-001'
  const exists = await db.collection('groups').where({ groupId }).count()
  if (exists.total > 0) {
    return { groupId, created: false, message: '测试小组已存在' }
  }

  const now = new Date().toISOString()

  await db.collection('groups').add({
    data: {
      groupId,
      name: '早起鸟训练营',
      description: '测试用习惯小组',
      icon: '🌳',
      inviteCode: 'TEST01',
      checkinType: CHECKIN_TYPE.BUTTON,
      checkinTimeRange: { start: '00:00', end: '23:59' },
      textCheckinMinLength: 0,
      punishMode: PUNISH_MODE.MILD,
      checkinRateThreshold: 0.8,
      isPublic: true,
      maxMembers: 8,
      tags: ['早起', '打卡'],
      leaderOpenid: openid,
      memberCount: 1,
      currentTreeType: 'oak',
      treeEnergy: 120,
      treeLevel: 2,
      treeStatus: TREE_STATUS.GROWING,
      lowRateStreak: 0,
      lastStatDate: '',
      createdAt: now,
      updatedAt: now
    }
  })

  await db.collection('group_members').add({
    data: {
      groupId,
      openid,
      role: 'leader',
      nickName: user.nickName,
      avatarUrl: user.avatarUrl,
      continuousDays: 0,
      totalCheckins: 0,
      missedDays: 0,
      lastCheckinDate: '',
      status: 'active',
      joinedAt: now,
      leftAt: null
    }
  })

  return { groupId, inviteCode: 'TEST01', created: true, message: '测试小组创建成功' }
}

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID || event.openid || 'console_test_user'
  const isConsoleTest = !wxContext.OPENID

  const mode = event.mode || 'all'

  try {
    const user = await ensureUser(db, openid, {
      nickName: event.nickName || '测试用户',
      avatarUrl: event.avatarUrl || ''
    })

    const summary = []

    if (mode === 'all' || mode === 'catalog') {
      summary.push(await seedCollection(db, 'tree_catalog', TREE_CATALOG, 'treeType'))
      summary.push(await seedCollection(db, 'dare_templates', DARE_TEMPLATES, 'dareId'))
    }

    if (mode === 'all' || mode === 'testGroup') {
      summary.push(await seedTestGroup(db, openid, user))
    }

    return {
      success: true,
      message: isConsoleTest
        ? '数据库初始化完成（控制台测试模式，无真实用户登录态）'
        : '数据库初始化完成',
      openid,
      isConsoleTest,
      summary
    }
  } catch (err) {
    console.error('initDatabase error:', err)
    return { success: false, message: err.message || '初始化失败' }
  }
}
