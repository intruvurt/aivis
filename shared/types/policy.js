/**
 * Policy and permissions types
 */
export function hasPermission(userPolicies, resource, action) {
    return userPolicies.some((policy) => policy.permissions.some((perm) => perm.resource === resource && perm.actions.includes(action)));
}
//# sourceMappingURL=policy.js.map