export type CampusMission = {
  id: string;
  title: string;
  version: string;
  required: boolean;
  status: 'not_started' | 'submitted' | 'approved' | 'changes_requested' | 'rejected' | 'unknown';
  href: string;
};
export type CampusScope = {
  enrollmentId: string;
  courseId: string;
  cohortId: string;
  graduate?: boolean;
  officeOpen?: boolean;
  externalPartner?: true;
  courseTitle: string;
  cohortName: string;
};
export type CampusSnapshot = {
  guidedLessons?: boolean;
  staffPublicationReader?: boolean;
  schemaVersion: 1;
  fetchedAt: string;
  viewer: { id: string; displayName: string };
  scopes: CampusScope[];
  selectedEnrollmentId: string | null;
  lessons: {
    id: string;
    title: string;
    day: number;
    week?: number;
    version: string;
    completed: boolean;
    /** Not open yet for this enrollment (classroom progression rule); absent when unknown. */
    locked?: boolean;
    /** Locked for this enrollment, but the viewer is staff/admin and may open it as a read-only preview. */
    staffPreview?: boolean;
    href: string;
    missions: CampusMission[];
  }[];
  links: { classes: string; questions: string };
  // Peer feedback / launch eligibility needs a separate server rule, not fake XP.
  launchEligibility: null;
};

export function selectedOfficeOpen(snapshot: CampusSnapshot) {
  const scope = snapshot.scopes.find(row => row.enrollmentId === snapshot.selectedEnrollmentId);
  return !!scope && scope.officeOpen !== false;
}
