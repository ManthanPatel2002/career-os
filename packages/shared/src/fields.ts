/**
 * Career fields. Role fit asks "is this job in the user's field?"; the field comes from the user's target titles
 * (or an explicit choice), never from a built-in assumption that everyone is a software engineer.
 */
export interface CareerField {
  key: string;
  label: string;
  /** Job titles that belong to this field. */
  roles: RegExp;
  /** Titles that use the same words for different work ("Business Development", "Landscape Architect"). */
  not?: RegExp;
}

const NOT_SOFTWARE =
  /\b(business|corporate|fund|real[- ]estate|land|property|community|leadership|workforce|talent|people|career|economic|international|organi[sz]ational|market|channel|partner(ship)?s?|sales|brand|professional|youth|learning (and|&)|training (and|&)|curriculum|course|instructional) develop(er|ment)\b|\b(landscape|building|residential) architect|\b(developer|dev) (relations|advoca\w*|evangelis\w*|marketing|community|success)\b|\bdevrel\b|\bevangelist\b|\b(sales|pre-?sales) engineer/i;

export const CAREER_FIELDS: CareerField[] = [
  // First, because "engineer" alone reads as software.
  { key: 'engineering', label: 'Mechanical, electrical and civil engineering', roles: /\b(mechanical|electrical|civil|structural|chemical|manufacturing|industrial|aerospace|automotive|geotechnical|petroleum|mining|marine|hvac|process) (design |project |maintenance )?engineer(ing)?\b/i },
  { key: 'software', label: 'Software engineering', not: NOT_SOFTWARE, roles: /\b(develop(er|ment)|engineer(ing)?|software|programmer|coder|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|android|ios|devops|sre|cloud|architect|sde|mern|mean|react|node|python|java|typescript|javascript|php|golang|\.net|technical lead|tech lead|cto)\b/i },
  { key: 'data', label: 'Data and AI', roles: /\b(data|analytics?|analyst|machine learning|ml|ai|llm|scientist|bi|business intelligence|statistic)\w*\b/i },
  { key: 'design', label: 'Design and UX', roles: /\b(design(er)?|ux|ui|user experience|user research(er)?|interaction|visual|graphic|illustrat(or|ion)|art director|creative)\b/i },
  { key: 'product', label: 'Product and project management', roles: /\b(product (manager|owner|lead|director)|project manager|program(me)? manager|scrum master|delivery manager|pmo)\b/i },
  { key: 'marketing', label: 'Marketing and content', roles: /\b(marketing|marketer|seo|sem|content|copywriter|brand|growth|social media|communications?|pr manager|community manager|developer (relations|advocate|advocacy|evangelist|marketing)|devrel)\b/i },
  { key: 'sales', label: 'Sales and customer success', roles: /\b(sales|account (executive|manager)|business development|bdr|sdr|customer success|pre-?sales|solutions? (consultant|engineer))\b/i },
  { key: 'finance', label: 'Finance and accounting', roles: /\b(financ(e|ial)|accountant|accounting|audit(or)?|controller|treasury|tax|fp&a|bookkeep\w*|investment|analyst, finance)\b/i },
  { key: 'people', label: 'People and HR', roles: /\b(hr|human resources|people (partner|operations|ops)|recruit(er|ing|ment)|talent|payroll|l&d|learning and development)\b/i },
  { key: 'operations', label: 'Operations and supply chain', roles: /\b(operations?|supply chain|logistics|procurement|purchasing|warehouse|fulfil?ment|planner|inventory)\b/i },
  { key: 'consulting', label: 'Consulting and strategy', roles: /\b(consultant|consulting|strategy|strategist|advisor|business analyst)\b/i },
  { key: 'healthcare', label: 'Healthcare', roles: /\b(nurse|nursing|physician|doctor|clinical|medical|pharmac\w+|therapist|healthcare)\b/i },
  { key: 'education', label: 'Education and training', roles: /\b(teacher|lecturer|professor|tutor|instructor|trainer|educator|curriculum)\b/i },
  { key: 'legal', label: 'Legal and compliance', roles: /\b(lawyer|attorney|legal|counsel|paralegal|compliance|contracts? manager)\b/i },
];

/** Is this title work in the field? */
export const inField = (f: CareerField, title: string) => f.roles.test(title) && !f.not?.test(title);

/** The primary field of one title: the first field in CAREER_FIELDS whose roles match it. */
export function fieldOf(title: string): CareerField | null {
  return CAREER_FIELDS.find((f) => inField(f, title)) ?? null;
}

/** The fields that a set of target titles (one primary field each) or explicit field keys belong to. */
export function fieldsFor(targetTitles: string[], explicit: string[] = []): CareerField[] {
  const keys = new Set(explicit);
  for (const t of targetTitles) {
    const f = fieldOf(t);
    if (f) keys.add(f.key);
  }
  return CAREER_FIELDS.filter((f) => keys.has(f.key));
}
