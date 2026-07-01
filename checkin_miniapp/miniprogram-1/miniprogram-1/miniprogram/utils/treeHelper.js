// utils/treeHelper.js
// 树木进阶和树种切换工具函数

// 树种配置
const SPECIES_CONFIG = {
  oak: {
    code: 'oak',
    name: '橡树',
    unlockCondition: '初始解锁',
    unlockType: 'initial',
    baseImageDir: 'oak'
  },
  maple: {
    code: 'maple',
    name: '枫树',
    unlockCondition: '累计能量达到2400',
    unlockType: 'lifetime_energy',
    unlockValue: 2400,
    baseImageDir: 'maple'
  },
  cherry: {
    code: 'cherry',
    name: '樱花树',
    unlockCondition: '累计能量达到4800',
    unlockType: 'lifetime_energy',
    unlockValue: 4800,
    baseImageDir: 'cherry'
  },
  pine: {
    code: 'pine',
    name: '松树',
    unlockCondition: '连续30天全员打卡',
    unlockType: 'consecutive_full',
    unlockValue: 30,
    baseImageDir: 'pine'
  }
};

// 能量进阶配置（6个阶段）
const STAGES = [
  { code: 'seed', name: '种子', minEnergy: 0, maxEnergy: 149 },
  { code: 'sprout', name: '嫩芽', minEnergy: 150, maxEnergy: 449 },
  { code: 'seedling', name: '小树苗', minEnergy: 450, maxEnergy: 899 },
  { code: 'growing', name: '成长树', minEnergy: 900, maxEnergy: 1499 },
  { code: 'flowering', name: '开花树', minEnergy: 1500, maxEnergy: 2399 },
  { code: 'mature', name: '共振大树', minEnergy: 2400, maxEnergy: Infinity }
];

const ALL_SPECIES = ['oak', 'maple', 'cherry', 'pine'];

// 切换能量消耗
const SWITCH_COST = 2400;

/**
 * 读取小组用于「当前树形态」的能量值
 * currentEnergy 为 0 时不能回退到 treeEnergy/totalEnergy（切换树种后会扣到 0）
 */
function getGroupCurrentEnergy(group) {
  if (!group) return 0
  if (group.currentEnergy != null && group.currentEnergy !== '') {
    return Number(group.currentEnergy)
  }
  return Number(group.totalEnergy || group.treeEnergy || 0)
}

/**
 * 根据能量获取当前形态
 * @param {number} energy - 当前能量
 * @returns {object} { code, name, minEnergy, maxEnergy }
 */
function getStageByEnergy(energy) {
  const e = Number(energy) || 0;
  for (const stage of STAGES) {
    if (e >= stage.minEnergy && e <= stage.maxEnergy) {
      return {
        code: stage.code,
        name: stage.name,
        minEnergy: stage.minEnergy,
        maxEnergy: stage.maxEnergy === Infinity ? 2400 : stage.maxEnergy,
        isMax: stage.code === 'mature'
      };
    }
  }
  return { code: 'seed', name: '种子', minEnergy: 0, maxEnergy: 149, isMax: false };
}

// 形态代码 → 图片文件名（与 images/trees/*/stage-N.png 一致）
const STAGE_IMAGE_FILE = {
  seed: 'stage-0',
  sprout: 'stage-1',
  seedling: 'stage-2',
  growing: 'stage-3',
  flowering: 'stage-4',
  mature: 'stage-5'
};

/**
 * 根据树种和形态获取图片路径（各树种各阶段使用各自图片）
 * @param {string} species - 树种代码
 * @param {string} stageCode - 形态代码
 * @returns {string} 图片路径
 */
function getTreeImagePath(species, stageCode) {
  const actualSpecies = SPECIES_CONFIG[species] ? species : 'oak';
  const fileName = STAGE_IMAGE_FILE[stageCode] || 'stage-0';
  return `/images/trees/${actualSpecies}/${fileName}.png`;
}

/**
 * 全部树种阶段图片路径（供页面静态引用，避免打包时被 ignoreDevUnusedFiles 过滤）
 */
function getAllTreeImageAssets() {
  const files = Object.values(STAGE_IMAGE_FILE);
  return ALL_SPECIES.flatMap((species) =>
    files.map((file) => `/images/trees/${species}/${file}.png`)
  );
}

/**
 * 根据树种获取名称
 * @param {string} species - 树种代码
 * @returns {string} 树种名称
 */
function getSpeciesName(species) {
  return SPECIES_CONFIG[species]?.name || '橡树';
}

/**
 * 根据形态代码获取形态名称
 * @param {string} stageCode - 形态代码
 * @returns {string} 形态名称
 */
function getStageName(stageCode) {
  const stage = STAGES.find(s => s.code === stageCode);
  return stage?.name || '种子';
}

/**
 * 计算能量进度百分比（用于进度条显示）
 * @param {number} energy - 当前能量
 * @returns {object} { percent, nextStage, nextEnergy, displayText }
 */
function getEnergyProgress(energy) {
  const stage = getStageByEnergy(energy);
  if (stage.isMax) {
    return {
      percent: 100,
      nextStage: '已达到共振大树',
      nextEnergy: 2400,
      displayText: `${energy}/2400`
    };
  }
  const stageStart = stage.minEnergy;
  const stageEnd = stage.maxEnergy;
  const stageRange = stageEnd - stageStart;
  const stageProgress = stageRange > 0 ? (energy - stageStart) / stageRange : 0;
  // 总体进度（相对 2400）
  const totalPercent = Math.min(Math.floor((energy / 2400) * 100), 100);
  // 下一阶段信息
  const nextStageIndex = STAGES.findIndex(s => s.code === stage.code) + 1;
  const nextStage = nextStageIndex < STAGES.length ? STAGES[nextStageIndex] : null;
  const nextEnergy = nextStage ? nextStage.minEnergy : 2400;
  const energyToNext = Math.max(0, nextEnergy - energy);
  return {
    percent: totalPercent,
    stagePercent: Math.min(Math.floor(stageProgress * 100), 100),
    nextStage: nextStage ? nextStage.name : '共振大树',
    nextEnergy,
    energyToNext,
    displayText: `${energy}/2400`,
    stageDisplay: `距离「${nextStage ? nextStage.name : '共振大树'}」还需 ${energyToNext} 能量`
  };
}

/**
 * 检查树种是否已解锁
 * @param {string} species - 树种代码
 * @param {number} lifetimeEnergy - 累计总能量
 * @param {number} consecutiveFullDays - 连续全员打卡天数
 * @param {Array} unlockedSpecies - 已解锁树种列表
 * @returns {boolean}
 */
function isSpeciesUnlocked(species, lifetimeEnergy, consecutiveFullDays, unlockedSpecies) {
  if (species === 'oak') return true;
  // 检查是否已在解锁列表中
  if (unlockedSpecies && unlockedSpecies.some(item => item.species === species)) {
    return true;
  }
  // 按条件检查
  const config = SPECIES_CONFIG[species];
  if (!config) return false;
  if (config.unlockType === 'lifetime_energy') {
    return (lifetimeEnergy || 0) >= config.unlockValue;
  }
  if (config.unlockType === 'consecutive_full') {
    return (consecutiveFullDays || 0) >= config.unlockValue;
  }
  return false;
}

/**
 * 获取解锁进度描述
 * @param {string} species - 树种代码
 * @param {number} lifetimeEnergy - 累计总能量
 * @param {number} consecutiveFullDays - 连续全员打卡天数
 * @returns {string}
 */
function getUnlockProgressText(species, lifetimeEnergy, consecutiveFullDays) {
  const config = SPECIES_CONFIG[species];
  if (!config) return '未知';
  if (species === 'oak') return '初始解锁';
  if (config.unlockType === 'lifetime_energy') {
    const need = Math.max(0, config.unlockValue - (lifetimeEnergy || 0));
    return need > 0 ? `还需 ${need} 能量` : '已解锁';
  }
  if (config.unlockType === 'consecutive_full') {
    const days = consecutiveFullDays || 0;
    return days < config.unlockValue ? `连续全员打卡 ${days}/${config.unlockValue} 天` : '已解锁';
  }
  return '未知';
}

/**
 * 切换树种计算
 * @param {number} currentEnergy - 当前能量
 * @param {string} currentSpecies - 当前树种
 * @param {string} newSpecies - 目标树种
 * @returns {object} { success, message, oldTreeRecord, newEnergy, newStage }
 */
function switchSpecies(currentEnergy, currentSpecies, newSpecies) {
  if (currentEnergy < SWITCH_COST) {
    return {
      success: false,
      message: '能量不足2400，无法切换树种'
    };
  }
  if (!SPECIES_CONFIG[newSpecies]) {
    return {
      success: false,
      message: '未知树种'
    };
  }
  // 保存旧树到图鉴
  const currentStage = getStageByEnergy(currentEnergy);
  const oldTreeRecord = {
    species: currentSpecies,
    name: getSpeciesName(currentSpecies),
    finalStage: currentStage.code,
    finalStageName: currentStage.name,
    finalEnergy: currentEnergy,
    unlockDate: new Date().toISOString()
  };
  // 新树能量 = 当前能量 - 2400
  const newEnergy = currentEnergy - SWITCH_COST;
  const newStage = getStageByEnergy(newEnergy);
  return {
    success: true,
    oldTreeRecord,
    newEnergy,
    newStage,
    newSpecies,
    newSpeciesName: getSpeciesName(newSpecies)
  };
}

/**
 * 获取所有树种配置列表
 * @returns {Array}
 */
function getAllSpeciesConfig() {
  return Object.keys(SPECIES_CONFIG).map(key => ({
    code: key,
    name: SPECIES_CONFIG[key].name,
    unlockCondition: SPECIES_CONFIG[key].unlockCondition,
    unlockType: SPECIES_CONFIG[key].unlockType,
    unlockValue: SPECIES_CONFIG[key].unlockValue || 0
  }));
}

/**
 * 计算每日能量（用于能量结算）
 * @param {number} checkinCount - 打卡人数
 * @param {number} totalMembers - 总人数
 * @returns {number} 当日获得的能量
 */
function calculateDailyEnergy(checkinCount, totalMembers) {
  if (totalMembers <= 0) return 0;
  const rate = checkinCount / totalMembers;
  let energy = Math.floor(100 * rate);
  // 全员打卡额外奖励
  if (rate === 1 && checkinCount > 0) {
    energy += 20;
  }
  return energy;
}

module.exports = {
  SPECIES_CONFIG,
  STAGES,
  SWITCH_COST,
  getGroupCurrentEnergy,
  getStageByEnergy,
  getTreeImagePath,
  getAllTreeImageAssets,
  getSpeciesName,
  getStageName,
  getEnergyProgress,
  isSpeciesUnlocked,
  getUnlockProgressText,
  switchSpecies,
  getAllSpeciesConfig,
  calculateDailyEnergy
};
