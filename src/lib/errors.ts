/**
 * 将常见的 Supabase / 网络英文错误提示翻译为中文。
 * 已包含中文的错误信息（如云端 RAISE EXCEPTION 抛出的中文）原样返回。
 */
export function translateError(message: string | null | undefined): string {
  const m = (message ?? '').toLowerCase();
  if (!m) return '';

  // ---- 网络类 ----
  if (/failed to fetch|network request failed|fetch failed|network error|timed? ?out|timeout|abort|connect.*refused|socket|unreachable/i.test(m)) {
    return '网络连接失败，请检查网络后重试';
  }
  // ---- 认证类 ----
  if (/invalid login credentials|invalid email|password.*incorrect|user not found|no user found|invalid api key/i.test(m)) {
    return '用户名或密码错误';
  }
  if (/already registered|already been registered|signup.*exists|user already exists/i.test(m)) {
    return '该账号已注册，请直接登录';
  }
  if (/email not confirmed|email confirmation|confirm.*email/i.test(m)) {
    return '邮箱尚未验证';
  }
  if (/at least 6|too short|6 characters/i.test(m)) {
    return '密码至少需要 6 位';
  }
  if (/jwt expired|refresh token|session missing|auth session|token has expired|invalid token/i.test(m)) {
    return '登录已过期，请重新登录';
  }
  // ---- 权限类 ----
  if (/row.?level security|permission denied|violates row|not authorized|forbidden/i.test(m)) {
    return '没有操作权限，请联系管理员';
  }
  // ---- 数据类 ----
  if (/check constraint|violates check/i.test(m)) {
    return '数据状态不符合规则（云端约束未更新？），请检查后重试';
  }
  if (/function .* does not exist/i.test(m)) {
    return '云端服务不可用，请检查数据库配置或联系管理员';
  }
  if (/duplicate key|unique constraint|already exists/i.test(m)) {
    return '数据重复，请检查后重试';
  }
  if (/does not exist|not found/i.test(m)) {
    return '数据不存在或已被删除';
  }
  if (/null value in column/i.test(m)) {
    return '数据不完整，请检查后重试';
  }
  if (/database error saving new user/i.test(m)) {
    return '注册失败，请稍后重试';
  }
  if (/database error querying schema|database error find user/i.test(m)) {
    return '数据库连接异常，请稍后重试';
  }
  return message ?? '';
}
