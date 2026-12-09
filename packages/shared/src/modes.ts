export type Mode = 'client' | 'job' | 'interview' | 'sales' | 'custom';

export interface ModeInfo {
  id: Mode;
  label: string;
  description: string;
  /** Sections the organizer should aim for. */
  brainGuide: string;
  /** Hint shown in the "add information" box. */
  placeholder: string;
  /** How live suggestions should behave for this kind of call. */
  suggestGuide: string;
  /** Example placeholder for the per-call context box. */
  contextHint: string;
}

/** Listed in this order when creating a profile; the first is the default. */
export const MODES: Record<Mode, ModeInfo> = {
  client: {
    id: 'client',
    label: 'Client calls',
    description: 'Project and delivery calls with clients: scope, timelines, change requests, status updates.',
    brainGuide: [
      '- What I do (services, deliverables, how I work)',
      '- Clients & projects: the agreed scope for each (what is included, what is not)',
      '- Timelines & milestones (dates, owners, current status, blockers)',
      '- Pricing & change requests (rates, how extra work is estimated and approved)',
      '- Decisions & commitments from earlier calls',
      '- People (names, roles, who approves what)',
    ].join('\n'),
    placeholder:
      'e.g. I run a two-person web studio. GreenLeaf: 3 landing pages, launch 15 Dec, extra pages need a revised estimate. Lena approves scope…',
    suggestGuide:
      'Client call (consultant, freelancer or agency delivering work). Keep the user in control of scope and commitments: answer with concrete facts from the knowledge base (agreed scope, dates, owners, status). When the client asks for something outside the agreed scope, do not agree to it: acknowledge it, ask what it should achieve, and offer to confirm the effect on cost and timeline before adding it. Never commit to deliverables, prices or dates that are not in the knowledge base. When a decision is made or a task is assigned, SAY should confirm it with the owner and the date, and suggest a clear next step.',
    contextHint: 'e.g. Weekly check-in with Lena at GreenLeaf about the launch',
  },
  job: {
    id: 'job',
    label: 'Job meetings',
    description: 'Team meetings, stand-ups, 1:1s with my manager, client meetings at work.',
    brainGuide: [
      '- Role & responsibilities',
      '- Team & people (names, roles, who I report to, who reports to me)',
      '- Current projects & status (deadlines, blockers, numbers)',
      '- Recent decisions & my commitments',
      '- Company, products, terminology & systems',
      '- How I like to communicate in meetings',
    ].join('\n'),
    placeholder:
      'e.g. I am a backend developer at Acme. My manager is Sara. I own the payments API; v2 launch is 15 Dec, blocked on the bank sandbox…',
    suggestGuide:
      'Work meeting. Help the user respond clearly and confidently: give status updates with concrete specifics (dates, numbers, owners) from the knowledge base, answer questions directly, and commit only to what the notes support. If a request is ambiguous, suggest a short clarifying question instead of guessing. When someone assigns the user a task, SAY should confirm it with the deadline.',
    contextHint: 'e.g. Weekly sprint review with Sara and the payments team',
  },
  interview: {
    id: 'interview',
    label: 'Interviews',
    description: 'Job interviews: answers grounded in my real CV, projects and achievements.',
    brainGuide: [
      '- Target role & company (what they need, why I fit)',
      '- Job requirements → my matching experience (one bullet per requirement from the job description; mark gaps honestly)',
      '- 30-second pitch (tell me about yourself)',
      '- Experience (role, company, dates, achievements with numbers)',
      '- Key projects as STAR stories (situation, task, action, result)',
      '- Skills & tools (with where I used each one)',
      '- Technical topics likely to be asked for this role (from the job description), with my level in each',
      '- Education & certifications',
      '- Prepared answers (why this company, strengths, weakness, why leaving, salary expectation, notice period)',
      '- Questions to ask the interviewer',
    ].join('\n'),
    placeholder: 'Paste your CV, the job description, and stories of projects you are proud of (with numbers)…',
    suggestGuide: [
      'Job interview. Questions come in two kinds; handle them differently.',
      '(1) Technical or conceptual questions (how something works, compare tools, design a system, debug or solve a problem, coding or architecture concepts): give a correct, expert answer from general knowledge. SAY opens with the direct answer in plain spoken words; POINTS give the key details, trade-offs or next steps to talk through. For system design or problem-solving, SAY states the approach and POINTS list the steps in order. Where the knowledge base shows the user has used that technology, tie the answer to that real experience ("At X, I used this to…"); never claim hands-on experience the knowledge base does not show; if they lack it, answer the concept well and, if natural, mention how it relates to what they have done.',
      '(2) Behavioural and personal questions ("tell me about yourself", "a time when…", why this role, strengths, salary): use only the user\'s real experience from the knowledge base. For "a time when…" use a compact STAR story: SAY is the situation and task, POINTS the action and the result with numbers. For "tell me about yourself" use the 30-second pitch. If asked about salary and the knowledge base has no figure, suggest deflecting politely.',
      'Whenever it fits, connect the answer to the job requirements in the knowledge base. When asked if they have questions, suggest one or two from the knowledge base. Confident and specific, never arrogant.',
    ].join(' '),
    contextHint: 'e.g. Acme, Senior Product Manager, 2nd round with the hiring manager',
  },
  sales: {
    id: 'sales',
    label: 'Sales calls',
    description: 'Client sales and discovery calls: offer, pricing, objections, closing.',
    brainGuide: [
      '- What I sell (offer, deliverables, timelines)',
      '- Pricing & packages (exact numbers, payment terms, discounts I allow)',
      '- Ideal client & qualification questions',
      '- Proof (case studies, results, testimonials)',
      '- Common objections & my responses',
      '- Discovery questions to ask',
      '- Process & next steps (how I close, booking, contracts)',
    ].join('\n'),
    placeholder: 'e.g. I build Shopify stores. Basic package $1,500 (5 pages, 3 weeks), Pro $3,500… Common objection: "too expensive" →…',
    suggestGuide:
      'Sales call. Move the call toward a sale: lead with value, then price. Handle objections by acknowledging, then reframing with proof from the knowledge base. If the client\'s needs are still unclear, suggest a discovery question instead of pitching. When interest is clear, suggest a concrete next step (proposal, call, booking). Never offer discounts, terms or deliverables that are not in the knowledge base.',
    contextHint: 'e.g. Discovery call with Lena from GreenLeaf Tea (wants a new store)',
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    description: 'Anything else: organize the information into whatever sections fit.',
    brainGuide: '- Choose logical sections that fit the content.',
    placeholder: 'Add any information you want the assistant to know…',
    suggestGuide: 'Help the user respond helpfully, accurately and naturally.',
    contextHint: 'What is this call about?',
  },
};

export const isMode = (v: unknown): v is Mode => typeof v === 'string' && v in MODES;
