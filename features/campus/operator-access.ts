/** Only a server-verified, active EDU profile may use enrollment-free space review. */
export function canReviewCampus(user: {role?: string; status?: string} | null | undefined) {
 return user?.status === 'active' && (user.role === 'admin' || user.role === 'staff');
}
export function campusReviewPath(cohort?: string) {
 const q = cohort ? new URLSearchParams({cohort}) : new URLSearchParams({room:'study'});
 return '/campus/operator?'+q.toString();
}
