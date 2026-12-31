// Existing activated accounts keep their current terms. Invitation expiry
// governs redemption only and never supplies this separate service deadline.
export const VERSION = '0027_account_grant';
export const SQL = `
ALTER TABLE mao_accounts ADD COLUMN grant_expires_at INTEGER
 CHECK(grant_expires_at IS NULL OR
       (typeof(grant_expires_at) = 'integer' AND grant_expires_at BETWEEN 1 AND 8640000000000000));
`;
