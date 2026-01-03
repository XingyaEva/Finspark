#!/usr/bin/env node
/**
 * Finspark 投资分析 - 数据库自动初始化脚本
 * 
 * 功能：
 * 1. 检查本地 D1 数据库是否存在数据
 * 2. 如果数据库为空或不存在，自动执行迁移和种子数据导入
 * 3. 确保每次启动服务时数据库都有完整数据
 */

import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

const D1_STATE_DIR = '.wrangler/state/v3/d1';
const DB_NAME = 'genspark-financial-db';

// 颜色输出
const colors = {
  green: (text) => `\x1b[32m${text}\x1b[0m`,
  yellow: (text) => `\x1b[33m${text}\x1b[0m`,
  red: (text) => `\x1b[31m${text}\x1b[0m`,
  cyan: (text) => `\x1b[36m${text}\x1b[0m`,
  bold: (text) => `\x1b[1m${text}\x1b[0m`,
};

function log(message, type = 'info') {
  const prefix = {
    info: colors.cyan('[DB-INIT]'),
    success: colors.green('[DB-INIT]'),
    warn: colors.yellow('[DB-INIT]'),
    error: colors.red('[DB-INIT]'),
  };
  console.log(`${prefix[type]} ${message}`);
}

function runCommand(command, description) {
  log(`${description}...`, 'info');
  try {
    execSync(command, { stdio: 'inherit' });
    log(`${description} 完成`, 'success');
    return true;
  } catch (error) {
    log(`${description} 失败: ${error.message}`, 'error');
    return false;
  }
}

async function checkDatabaseStatus() {
  try {
    const result = execSync(
      `npx wrangler d1 execute ${DB_NAME} --local --command="SELECT COUNT(*) as count FROM stocks;" 2>&1`,
      { encoding: 'utf-8' }
    );
    
    // 解析返回的 JSON 结果
    const match = result.match(/"count":\s*(\d+)/);
    if (match) {
      return parseInt(match[1], 10);
    }
    return 0;
  } catch (error) {
    // 表不存在或数据库未初始化
    return -1;
  }
}

async function main() {
  console.log('\n' + colors.bold('🚀 Finspark 投资分析 - 数据库初始化检查') + '\n');
  
  // 检查 D1 状态目录是否存在
  const d1StateExists = existsSync(D1_STATE_DIR);
  
  if (!d1StateExists) {
    log('本地数据库目录不存在，需要完整初始化', 'warn');
  }
  
  // 检查数据库中的股票数量
  const stockCount = await checkDatabaseStatus();
  
  if (stockCount === -1) {
    log('数据库未初始化或表不存在', 'warn');
    log('开始执行数据库迁移...', 'info');
    
    // 执行迁移
    if (!runCommand(`npx wrangler d1 migrations apply ${DB_NAME} --local`, '应用数据库迁移')) {
      process.exit(1);
    }
    
    // 导入种子数据
    if (!runCommand(`npx wrangler d1 execute ${DB_NAME} --local --file=./seed.sql`, '导入基础股票数据')) {
      process.exit(1);
    }
    
    if (!runCommand(`npx wrangler d1 execute ${DB_NAME} --local --file=./seed_more_stocks.sql`, '导入扩展股票数据')) {
      process.exit(1);
    }
    
    // 再次检查
    const newCount = await checkDatabaseStatus();
    log(`数据库初始化完成！共有 ${newCount} 只股票数据`, 'success');
    
  } else if (stockCount === 0) {
    log('数据库存在但没有股票数据，导入种子数据...', 'warn');
    
    // 导入种子数据
    if (!runCommand(`npx wrangler d1 execute ${DB_NAME} --local --file=./seed.sql`, '导入基础股票数据')) {
      process.exit(1);
    }
    
    if (!runCommand(`npx wrangler d1 execute ${DB_NAME} --local --file=./seed_more_stocks.sql`, '导入扩展股票数据')) {
      process.exit(1);
    }
    
    const newCount = await checkDatabaseStatus();
    log(`数据导入完成！共有 ${newCount} 只股票数据`, 'success');
    
  } else {
    log(`数据库状态正常，已有 ${stockCount} 只股票数据`, 'success');
  }
  
  console.log('\n' + colors.green('✅ 数据库检查完成，可以启动服务') + '\n');
}

main().catch((error) => {
  log(`初始化失败: ${error.message}`, 'error');
  process.exit(1);
});
