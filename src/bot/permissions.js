/**
 * Role helpers — checks against env-configured role IDs.
 * member is a Discord GuildMember object.
 */

function isOps(member) {
  return (
    member.roles.cache.has(process.env.DISCORD_OPS_ROLE_ID) ||
    member.roles.cache.has(process.env.DISCORD_MANAGEMENT_ROLE_ID)
  );
}

function isSales(member) {
  return member.roles.cache.has(process.env.DISCORD_SALES_ROLE_ID);
}

function isOpsOrSales(member) {
  return isOps(member) || isSales(member);
}

module.exports = { isOps, isSales, isOpsOrSales };
