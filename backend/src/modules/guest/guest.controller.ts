import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { ROLES } from '../../config/constants.js';
import {
  COLLEGE_NAME,
  COLLEGE_SUBTITLE,
} from '../pdf/institutional-header.js';

function requireGuest(req: AuthRequest, res: Response): boolean {
  if (!req.user || req.user.role !== ROLES.GUEST) {
    sendError(res, 'Guest access required.', 403);
    return false;
  }
  return true;
}

const INSTITUTION_PUBLIC = {
  name: COLLEGE_NAME,
  shortBadge: 'AUTONOMOUS • TIRUCHENGODE',
  autonomousLabel: 'Autonomous – Tiruchengode',
  affiliation: COLLEGE_SUBTITLE,
  address: 'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu',
  shortAddress: 'Tiruchengode – 637 215, Namakkal (Dt).',
  websiteUrl: 'https://www.ksrce.ac.in',
  websiteLabel: 'www.ksrce.ac.in',
  platformName: 'Digital Mentor–Mentee Management System',
  appVersion: 'v1.0',
} as const;

const GUEST_PERMISSIONS = {
  mode: 'READ_ONLY',
  badge: 'Read Only',
  message:
    'You are currently browsing as a Guest User. You can explore system information, features, and documents with view-only access.',
  allowed: [
    'Viewing public application information',
    'Exploring system features',
    'Reading the mentoring workflow',
    'Viewing approved documentation',
    'Accessing public institutional information',
  ],
  restricted: [
    'Viewing private student profiles',
    'Viewing personal student information',
    'Viewing private mentor records',
    'Accessing confidential counselling details',
    'Editing or deleting records',
    'Uploading documents',
    'Managing users',
    'Accessing administrative dashboards',
    'Accessing private analytics and reports',
  ],
} as const;

const PUBLIC_FEATURES = [
  {
    key: 'students',
    title: 'Student Management',
    summary: 'Centralized academic profile architecture for authorized campus roles.',
    purpose:
      'Maintains structured semester records, department classifications, and onboarding completeness within role-restricted directories.',
    benefits: [
      'Unified digital student master without fragmented spreadsheets',
      'Mandatory profile completion tracking for accurate mentoring context',
      'Strict directory scoping per student, mentor, HOD, and administration',
    ],
    capabilities: [
      'Centralized student profiles',
      'Academic information management',
      'Student directory for authorized users',
    ],
  },
  {
    key: 'mentorship',
    title: 'Mentor–Mentee Management',
    summary: 'Structured faculty mentor pairing with complete assignment continuity.',
    purpose:
      'Connects every student with a designated faculty mentor while recording assignment updates and department-level oversight.',
    benefits: [
      'Clear accountability between students and faculty mentors',
      'Audited mentor reassignment history across academic years',
      'Role-scoped mentee rosters for guided faculty interactions',
    ],
    capabilities: [
      'Mentor assignment',
      'Mentee visibility',
      'Guided mentoring workflows',
    ],
  },
  {
    key: 'counselling',
    title: 'Digital Counselling',
    summary: 'Documented multi-domain counselling records and timely follow-up tracking.',
    purpose:
      'Supports academic, skill, career, personal, and co-curricular mentoring discussions alongside dated faculty action items.',
    benefits: [
      'Consistent 5-domain digital documentation for mentoring sessions',
      'Follow-up tracking with derived due-soon and overdue states',
      'Actionable visibility for mentors and heads of department',
    ],
    capabilities: [
      'Counselling records',
      'Follow-up management',
      'Student development monitoring',
    ],
  },
  {
    key: 'academic',
    title: 'Academic Monitoring',
    summary: 'Internal assessments, semester progression, and early-warning signals.',
    purpose:
      'Brings internal assessment marks, active arrears, and semester performance together for timely academic intervention.',
    benefits: [
      'Early identification of students requiring academic guidance',
      'Server-enforced internal mark entry windows and audit trails',
      'Unified academic trend summaries for mentors and leadership',
    ],
    capabilities: [
      'Internal assessment tracking',
      'Attendance monitoring',
      'Academic performance insights',
    ],
  },
  {
    key: 'placement',
    title: 'Placement Readiness',
    summary: 'Structured placement preparation checkpoints with evidence verification.',
    purpose:
      'Guides final-year and pre-final students through resume, LinkedIn, aptitude, and career milestones verified by mentors and faculty.',
    benefits: [
      'Configurable year-wise and department-wise readiness tasks',
      'Verified PDF/link evidence before task completion',
      'Clear readiness status for mentors, HODs, and placement monitoring',
    ],
    capabilities: [
      'Placement preparation activities',
      'Evidence submission',
      'Mentor/admin verification workflows',
    ],
  },
  {
    key: 'certificates',
    title: 'Certificate Management',
    summary: 'Student co-curricular achievement submissions, review, and verification.',
    purpose:
      'Organizes workshop, internship, certification, and achievement records with documented approval and watermarked PDF support.',
    benefits: [
      'Verified achievement records for placement and record books',
      'Points-based recognition via institutional leaderboards',
      'Secure authenticated document viewing for authorized reviewers',
    ],
    capabilities: [
      'Certificate uploads',
      'Verification workflows',
      'Achievement records',
    ],
  },
  {
    key: 'monitoring',
    title: 'Attendance & Student Monitoring',
    summary: 'Recurring Saturday meeting records and monthly student progress monitoring.',
    purpose:
      'Tracks institutional Saturday mentoring meetings, attendance participation, and continuous student check-ins.',
    benefits: [
      'Consistent mentoring rhythm aligned with the college calendar',
      'Clear record of mentor-mentee attendance and meeting notes',
      'Timely follow-up reminders inside authorized portals',
    ],
    capabilities: [
      'Attendance records',
      'Monthly monitoring',
      'Student progress tracking',
    ],
  },
  {
    key: 'reports',
    title: 'Reports & Analytics',
    summary: 'Role-scoped institutional PDF dossiers and Excel analytics exports.',
    purpose:
      'Produces per-student Mentor–Mentee Record Books, department progress summaries, and college-wide leadership insights.',
    benefits: [
      'Standardized official PDF templates with KSRCE letterhead',
      'Spreadsheet exports protected against formula injection',
      'Read-only executive visibility for Principal and Admin roles',
    ],
    capabilities: [
      'Institutional reports',
      'Department-level analytics',
      'Supported export capabilities',
    ],
  },
  {
    key: 'announcements',
    title: 'Announcements',
    summary: 'Department and institution-wide notices delivered to appropriate roles.',
    purpose:
      'Broadcasts mentoring schedules, deadline notices, and academic updates directly within the portal notification center.',
    benefits: [
      'Targeted reach by institution, department, or mentoring cohort',
      'In-app inbox tracking with unread status per signed-in user',
      'Keeps urgent academic timelines visible to mentees and faculty',
    ],
    capabilities: [
      'Institutional announcements',
      'Department-level communication',
      'Role-aware notification workflows',
    ],
  },
  {
    key: 'growth',
    title: 'Growth Plans',
    summary: 'Structured student development goals across all five mentoring domains.',
    purpose:
      'Allows mentors to set milestone goals, monitor domain progress, and align academic improvement with career aspirations.',
    benefits: [
      'Goal progress calculated consistently across all 5 domains',
      'Read-only student visibility into personal milestones',
      'Supports longitudinal development from first year through graduation',
    ],
    capabilities: [
      'Student development goals',
      'Progress tracking',
      'Skill development planning',
    ],
  },
] as const;

const MENTORING_STAGES = [
  {
    step: 1,
    key: 'registration',
    title: 'Student Registration and Profile Management',
    summary: 'Students onboard with register numbers, department details, and complete structured personal/academic profiles.',
    details:
      'Administrators initialize department batches and provision institutional accounts. Students complete mandatory profile sections so faculty mentors have accurate background context from day one.',
  },
  {
    step: 2,
    key: 'assignment',
    title: 'Mentor Assignment',
    summary: 'Each student is assigned to a designated faculty mentor by department leadership.',
    details:
      'HODs and Administrators assign mentor-mentee cohorts and handle seamless reassignments whenever faculty responsibilities change, maintaining full continuity.',
  },
  {
    step: 3,
    key: 'interaction',
    title: 'Mentor–Mentee Interaction',
    summary: 'Regular scheduled Saturday mentoring sessions and direct check-ins build trust and clarity.',
    details:
      'Mentors conduct one-on-one or cohort meetings, discuss challenges early, and record constructive guidance within the platform.',
  },
  {
    step: 4,
    key: 'counselling',
    title: 'Counselling and Progress Monitoring',
    summary: 'Structured counselling discussions across academic, skill, career, personal, and co-curricular domains.',
    details:
      'Faculty log mentoring outcomes, upload supporting evidence when needed, and create dated follow-up action items to ensure issues do not go unresolved.',
  },
  {
    step: 5,
    key: 'academic',
    title: 'Academic Performance Review',
    summary: 'Internal assessment marks, attendance patterns, and arrear status are reviewed collaboratively.',
    details:
      'Early-warning indicators highlight downward shifts between assessments or active arrears so mentors can intervene constructively.',
  },
  {
    step: 6,
    key: 'development',
    title: 'Student Development Tracking',
    summary: 'Certificates, growth plan goals, and placement readiness tasks document holistic growth.',
    details:
      'Students build verifiable achievement portfolios, submit placement preparation evidence for verification, and track long-term growth plan goals.',
  },
  {
    step: 7,
    key: 'followup',
    title: 'Continuous Follow-up',
    summary: 'Department and institutional leadership review overall mentoring coverage while maintaining data privacy.',
    details:
      'Official Mentor–Mentee Record Books and scoped summaries support accreditation readiness and continuous mentoring quality across every semester.',
  },
] as const;

const ABOUT_SYSTEM_CONTENT = {
  introduction:
    'The Digital Mentor–Mentee Management System is an institutional web platform built for K.S.R. College of Engineering (Autonomous), Tiruchengode to digitize, standardize, and strengthen student mentoring across all academic departments.',
  institutionalPurpose:
    'Designed around AICTE and Anna University autonomous institutional mentoring practices, the platform unites students, faculty mentors, Heads of Department, the Principal, and Administrators within one role-scoped academic workspace.',
  objectives: [
    'Replace scattered paper logbooks and manual spreadsheets with structured digital mentoring records.',
    'Enable early academic intervention through transparent internal assessment, arrear, and attendance monitoring.',
    'Support holistic student growth through placement readiness verification, verified certificates, and domain-based growth plans.',
    'Protect student and faculty privacy with strict server-enforced Role-Based Access Control (RBAC) and audit logging.',
  ],
  problemsAddressed: [
    {
      challenge: 'Fragmented Paper Records',
      solution: 'Centralized multi-semester mentoring logs, meeting history, and per-student PDF Record Books.',
    },
    {
      challenge: 'Delayed Academic Risk Detection',
      solution: 'Consolidated internal marks and arrear insights help mentors engage students before semester exams.',
    },
    {
      challenge: 'Unverified Achievement & Placement Tracking',
      solution: 'Evidence-backed verification workflows ensure certificates and placement milestones are authentic.',
    },
    {
      challenge: 'Manual Department Reporting Overhead',
      solution: 'Instant role-scoped department and institution-level PDF/Excel summaries without manual re-entry.',
    },
  ],
  benefits: {
    students: [
      'Direct visibility into mentor assignments, personal growth goals, and verified achievements.',
      'Guided placement readiness checkpoints with transparent feedback on submitted evidence.',
      'Single place to review academic progress, counselling milestones, and mentoring reminders.',
    ],
    faculty: [
      'Complete overview of assigned mentees with prioritized follow-up items and Saturday meeting tracking.',
      'Streamlined verification of student certificates and placement readiness submissions.',
      'One-click export of formatted Mentor–Mentee Record Books for academic audits.',
    ],
  },
  digitalTransformationGoals: [
    'Paperless, auditable mentoring workflows from First Year orientation through Final Year placement.',
    'Consistent academic record formats across all UG and PG departments.',
    'Role-separated governance ensuring public visitors only explore approved non-confidential information.',
  ],
} as const;

const APPROVED_PUBLIC_GUIDES = [
  {
    id: 'application-user-guide',
    title: 'Application User Guide',
    category: 'General',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'Complete overview of portal sign-in, institutional role structure, navigation conventions, and security standards.',
    sections: [
      {
        heading: '1. Signing In Safely',
        body: 'Students may sign in using their Register Number or username. Faculty, HODs, Principal, and Administrators sign in with institutional credentials. First-time provisioned accounts are required to set a personal password before accessing protected portals.',
      },
      {
        heading: '2. Role Boundaries & Privacy',
        body: 'Every API request verifies signed JWT claims and institutional role permissions on the backend. Users only see students, departments, and mentoring records authorized for their role.',
      },
      {
        heading: '3. PWA Installation',
        body: 'Supported desktop and mobile browsers allow installing the portal as a Progressive Web App directly from the login screen for quick access.',
      },
    ],
  },
  {
    id: 'student-user-guide',
    title: 'Student User Guide',
    category: 'Students',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'How students complete their profile wizard, track growth plans, submit placement evidence, and upload achievements.',
    sections: [
      {
        heading: '1. Onboarding & Profile Completion',
        body: 'On first login, students complete essential academic, guardian, and contact details so assigned mentors can support them accurately.',
      },
      {
        heading: '2. Placement Readiness Evidence',
        body: 'Final-year and eligible students submit required resumes (PDF), LinkedIn profile URLs, or coding platform evidence for verification before tasks are marked verified.',
      },
      {
        heading: '3. Certificates & Growth Plans',
        body: 'Students upload co-curricular certificates for mentor verification and review personal Growth Plan goals in read-only mode.',
      },
    ],
  },
  {
    id: 'faculty-user-guide',
    title: 'Faculty User Guide',
    category: 'Faculty & Mentors',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'Workflow guide for faculty mentors managing cohorts, Saturday meetings, counselling notes, and verifications.',
    sections: [
      {
        heading: '1. Managing Assigned Mentees',
        body: 'Mentors access their active mentee roster, view academic internal marks, check active arrears, and track placement readiness progress.',
      },
      {
        heading: '2. Counselling & Follow-up Actions',
        body: 'Record structured counselling observations and schedule follow-up action items with automatic in-app reminder tracking.',
      },
      {
        heading: '3. Evidence Verification & PDF Record Books',
        body: 'Approve or request revision on uploaded student certificates and export official Mentor–Mentee Record Books.',
      },
    ],
  },
  {
    id: 'mentoring-workflow-guide',
    title: 'Mentor–Mentee Workflow Guide',
    category: 'Mentoring Process',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'Step-by-step lifecycle from student onboarding and mentor allocation through continuous semester follow-ups.',
    sections: [
      {
        heading: '1. Lifecycle Overview',
        body: 'Mentoring operates across seven coordinated phases: Student Registration -> Mentor Assignment -> Interaction -> Counselling & Monitoring -> Academic Review -> Development Tracking -> Continuous Follow-up.',
      },
      {
        heading: '2. Five-Domain Counselling Framework',
        body: 'Discussions cover Academic Development, Technical Skill Building, Career & Placement Planning, Personal Well-being, and Extra-Curricular Growth.',
      },
    ],
  },
  {
    id: 'system-overview',
    title: 'System Overview',
    category: 'Architecture & Governance',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'High-level institutional summary of modules, multi-role hierarchy, and security posture.',
    sections: [
      {
        heading: '1. Supported Institutional Roles',
        body: 'The platform supports Administrator, Principal (read-only institutional oversight), Head of Department (department oversight), Faculty Mentor, Student, and read-only Guest Visitor exploration.',
      },
      {
        heading: '2. Security & Session Governance',
        body: 'Sessions use JWT revocation on logout, password brute-force rate limiting, role-based API middleware, and non-confidential public guest isolation.',
      },
    ],
  },
  {
    id: 'frequently-asked-questions',
    title: 'Frequently Asked Questions',
    category: 'Support & FAQ',
    fileType: 'Public Guide (Markdown)',
    status: 'Approved Public Guide',
    downloadable: true,
    description:
      'Answers to common questions about guest exploration, role access, password recovery, and institutional mentoring.',
    sections: [
      {
        heading: 'What can a Guest account access?',
        body: 'Guest visitors can explore the public system overview, 7-step mentoring process, 10 platform module descriptions, approved user guides, and verified institutional contact details in strict read-only mode.',
      },
      {
        heading: 'Why are student records and analytics hidden in Guest mode?',
        body: 'To protect student privacy and institutional confidentiality, all student profiles, marks, counselling logs, and admin tools are blocked at the backend API layer.',
      },
      {
        heading: 'How do students or faculty obtain portal access?',
        body: 'Institutional accounts are provisioned and activated by the college Department HOD or System Administrator at K.S.R. College of Engineering.',
      },
    ],
  },
] as const;

export async function getGuestDashboard(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    mode: 'GUEST_READ_ONLY',
    readOnly: true,
    institution: INSTITUTION_PUBLIC,
    welcomeBanner: {
      badge: 'Welcome, Guest!',
      headlinePrefix: 'Explore the',
      headlineAccent: 'Mentor–Mentee',
      headlineSuffix: 'Platform',
      description:
        'Get an overview of how the system supports mentoring, academic progress, counselling, and overall student development at KSRCE.',
    },
    summaryCards: [
      { key: 'mentoring', title: 'Mentoring', description: 'Guided Academic Support', route: '/guest/mentoring-process' },
      { key: 'analytics', title: 'Analytics', description: 'Performance Insights', route: '/guest/features' },
      { key: 'counselling', title: 'Counselling', description: 'Student Support', route: '/guest/features?highlight=counselling' },
      { key: 'achievements', title: 'Achievements', description: 'Certificates & Recognitions', route: '/guest/features?highlight=certificates' },
    ],
    quickAccessCards: [
      {
        key: 'about',
        title: 'About the System',
        description: "Learn about the institution's Digital Mentor–Mentee Management System.",
        route: '/guest/about',
      },
      {
        key: 'mentoring-process',
        title: 'Mentoring Process',
        description: 'Understand how mentor assignment, interaction and student development work.',
        route: '/guest/mentoring-process',
      },
      {
        key: 'features',
        title: 'Key Features',
        description: 'Explore the major modules and capabilities of the application.',
        route: '/guest/features',
      },
      {
        key: 'documents',
        title: 'Guides & Documents',
        description: 'Access publicly available application guides and documentation.',
        route: '/guest/documents',
      },
    ],
    accessInfo: GUEST_PERMISSIONS,
    notifications: [],
  });
}

export async function getGuestAbout(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    institution: INSTITUTION_PUBLIC,
    about: ABOUT_SYSTEM_CONTENT,
  });
}

export async function getGuestMentoringProcess(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    institution: INSTITUTION_PUBLIC,
    stages: MENTORING_STAGES,
    confidentialityNotice:
      'This overview describes the institutional mentoring workflow only. Private counselling records and student details require authorized institutional sign-in.',
  });
}

export async function getGuestFeatures(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    institution: INSTITUTION_PUBLIC,
    features: PUBLIC_FEATURES,
  });
}

export async function getGuestDocuments(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    institution: INSTITUTION_PUBLIC,
    documents: APPROVED_PUBLIC_GUIDES,
    notice:
      'Only documentation explicitly approved for public Guest viewing is listed here. Uploaded student certificates and internal college records remain restricted.',
  });
}

export async function downloadGuestDocument(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  const docId = String(req.params.docId || '').trim();
  const guide = APPROVED_PUBLIC_GUIDES.find((item) => item.id === docId);

  if (!guide || !guide.downloadable) {
    return sendError(res, 'Approved public guide not found.', 404);
  }

  const lines = [
    `# ${guide.title}`,
    `${INSTITUTION_PUBLIC.name} — ${INSTITUTION_PUBLIC.autonomousLabel}`,
    `${INSTITUTION_PUBLIC.platformName} (${INSTITUTION_PUBLIC.appVersion})`,
    `Category: ${guide.category} | Status: ${guide.status}`,
    '',
    guide.description,
    '',
    ...guide.sections.flatMap((sec) => [`## ${sec.heading}`, sec.body, '']),
    '---',
    `${INSTITUTION_PUBLIC.address} | ${INSTITUTION_PUBLIC.websiteLabel}`,
  ];

  const markdown = lines.join('\n');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${guide.id}.md"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(markdown);
}

export async function getGuestContact(req: AuthRequest, res: Response) {
  if (!requireGuest(req, res)) return;
  return sendSuccess(res, {
    institution: INSTITUTION_PUBLIC,
    supportGuidance: [
      'Students seeking mentor assignment assistance or profile corrections should contact their respective Department Mentor or Head of Department inside the campus.',
      'Faculty and department coordinators requiring portal onboarding or credential resets may contact the Institutional Administrator through official campus channels.',
      'Public visitors can explore verified academic programs, campus departments, and official institutional announcements on the college website.',
    ],
    emptyDirectoryNote:
      'Direct internal staff emails and telephone extensions are omitted in Guest mode to respect institutional privacy. Visit the official K.S.R. College of Engineering website for public administrative office contacts.',
  });
}
