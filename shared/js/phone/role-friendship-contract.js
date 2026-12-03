/* ============================================================
 * role-friendship-contract.js —— B03-05 好友关系最小合同（客户端侧）
 *
 * 背景（R59 B 轨）：
 *   当前产品没有可信的「角色 ↔ 真人账号」好友关系签发方。生产默认必须
 *   拒绝读取仅好友可见的动态：不得按昵称、共同设备、聊天热度等本地线索
 *   推断关系，也不得虚构授权。
 *
 * 本文件只定义未来接入服务端签发方时必须满足的最小合同，本身不开放任何
 * 权限、不注册任何默认关系、不请求网络：
 *
 *   1. 每条关系记录必须带：issuer（签发方）、accountId（真人账号）、
 *      authorRoleId（动态作者角色稳定 ID）、viewerRoleId（查看者角色稳定 ID）、
 *      relationshipVersion（正整数，服务端递增）、grantedAt（毫秒时间戳）。
 *   2. verifiedBy 必须为 'server' —— 客户端计算、导入文件、旧本地记录
 *      一律视为未验证，直接忽略（legacy 记录只能由服务端迁移并重新签发，
 *      不允许客户端猜测归属）。
 *   3. revokedAt 非空即视为撤销，撤销后无论版本多高都不再建立关系。
 *   4. 版本只能前进：同一对 (accountId, authorRoleId, viewerRoleId) 取
 *      最高有效版本；低版本回放不得覆盖高版本授权。
 *   5. 读取方（readRecords）抛错、返回非数组、记录损坏时一律失败关闭，
 *      返回 null（不建立好友关系），由调用方按「非好友」处理。
 *
 * 接入方式（未来的服务端同步页面）：
 *   window.RoleFriendship = RoleFriendship.create({issuer, readRecords});
 *   window.RoleFriendshipAuthority = window.RoleFriendship;  // 只有验证通过的
 *   provider 才注册到 phone_context 读取的全局名；不注册 = 默认拒绝。
 * ============================================================ */

(function (global) {
    'use strict';

    var SERVER_VERIFICATION = 'server';

    function text(value) {
        return typeof value === 'string' ? value.trim() : '';
    }

    function positiveInteger(value) {
        return Number.isSafeInteger(value) && value > 0 ? value : 0;
    }

    /**
     * 校验单条好友关系记录。只返回通过全部服务端验证要求的值；
     * 任何字段缺失、类型错误或未经验证都返回 ok:false，由读取方忽略。
     */
    function validateRecord(record) {
        if (!record || typeof record !== 'object') return { ok: false, code: 'RECORD_INVALID' };
        var issuer = text(record.issuer);
        var accountId = text(record.accountId);
        var authorRoleId = text(record.authorRoleId);
        var viewerRoleId = text(record.viewerRoleId);
        var relationshipVersion = positiveInteger(record.relationshipVersion);
        var grantedAt = Number(record.grantedAt);
        if (!issuer || !accountId || !authorRoleId || !viewerRoleId) {
            return { ok: false, code: 'IDENTITY_FIELDS_REQUIRED' };
        }
        if (authorRoleId === viewerRoleId) return { ok: false, code: 'SELF_RELATIONSHIP' };
        if (!relationshipVersion) return { ok: false, code: 'RELATIONSHIP_VERSION_REQUIRED' };
        if (!Number.isFinite(grantedAt) || grantedAt <= 0) return { ok: false, code: 'GRANT_TIME_REQUIRED' };
        if (record.verifiedBy !== SERVER_VERIFICATION) return { ok: false, code: 'SERVER_VERIFICATION_REQUIRED' };
        if (record.status !== 'accepted') return { ok: false, code: 'RELATIONSHIP_NOT_ACCEPTED' };
        if (record.userAuthorized !== true) return { ok: false, code: 'USER_AUTHORIZATION_REQUIRED' };
        if (record.revoked === true) return { ok: true, value: null, code: 'REVOKED' };
        if (record.revokedAt != null) {
            var revokedAt = Number(record.revokedAt);
            if (!Number.isFinite(revokedAt) || revokedAt <= 0) return { ok: false, code: 'REVOCATION_TIME_INVALID' };
            return { ok: true, value: null, code: 'REVOKED' };
        }
        return {
            ok: true,
            value: {
                issuer: issuer,
                accountId: accountId,
                authorRoleId: authorRoleId,
                viewerRoleId: viewerRoleId,
                relationshipVersion: relationshipVersion,
                grantedAt: grantedAt,
                verifiedBy: SERVER_VERIFICATION,
                status: 'accepted',
                userAuthorized: true,
                revoked: false
            }
        };
    }

    /**
     * 创建一个只读取「服务端已验证记录」的关系提供者。
     * options.readRecords() 必须返回服务端同步下来的记录数组；
     * 任何异常或结构不符都按无关系处理（fail-closed）。
     *
     * read(accountId, authorRoleId, viewerRoleId) 返回与 phone_context
     * prepareFriendAudience 兼容的授权对象；未授权/撤销/未验证返回 null：
     *   {accountId, authorRoleId, viewerRoleId, status:'accepted',
     *    userAuthorized:true, revoked:false, version:'<正整数>'}
     */
    function create(options) {
        options = options || {};
        var issuer = text(options.issuer);
        var readRecords = typeof options.readRecords === 'function' ? options.readRecords : null;
        if (!issuer || !readRecords) throw new Error('FRIENDSHIP_AUTHORITY_CONFIG_REQUIRED');

        return Object.freeze({
            issuer: issuer,
            read: function (accountId, authorRoleId, viewerRoleId) {
                var account = text(accountId);
                var author = text(authorRoleId);
                var viewer = text(viewerRoleId);
                if (!account || !author || !viewer || author === viewer) return null;
                var records;
                try { records = readRecords(); } catch (_) { return null; }
                if (!Array.isArray(records)) return null;
                var latest = null;
                for (var record of records) {
                    var checked = validateRecord(record);
                    if (!checked.ok || checked.value === null) continue;
                    var value = checked.value;
                    if (value.issuer !== issuer) continue;
                    if (value.accountId !== account) continue;
                    if (value.authorRoleId !== author || value.viewerRoleId !== viewer) continue;
                    if (latest === null || value.relationshipVersion > latest.relationshipVersion) latest = value;
                }
                if (!latest) return null;
                return {
                    accountId: latest.accountId,
                    authorRoleId: latest.authorRoleId,
                    viewerRoleId: latest.viewerRoleId,
                    status: 'accepted',
                    userAuthorized: true,
                    revoked: false,
                    version: String(latest.relationshipVersion)
                };
            }
        });
    }

    global.RoleFriendship = Object.freeze({
        create: create,
        validateRecord: validateRecord,
        SERVER_VERIFICATION: SERVER_VERIFICATION
    });

})(typeof window !== 'undefined' ? window : globalThis);
