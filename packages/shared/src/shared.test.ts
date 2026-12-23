import { webAddress } from './text';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeUrl,
  titlesFromProfile,
  chunkText,
  classifyLocation,
  computeMatch,
  roleFit,
  extractRequirements,
  extractSkills,
  extractYears,
  jobFingerprint,
  normalizeWeights,
  sameVacancy,
  figuresIn,
  stripHtml,
  unsupportedClaims,
  detectSeniority,
  extractSalary,
  interviewerNames,
  type MatchProfileInput,
} from './index';

describe('location tiers', () => {
  it('ranks Ahmedabad, Gandhinagar, Gujarat and India correctly', () => {
    expect(classifyLocation({ location: 'Ahmedabad, Gujarat, India' }).tier).toBe(1);
    expect(classifyLocation({ location: 'GIFT City, Gandhinagar' }).tier).toBe(2);
    expect(classifyLocation({ location: 'Surat, Gujarat' }).tier).toBe(3);
    expect(classifyLocation({ location: 'Bengaluru, Karnataka' }).tier).toBe(5);
  });
  it('separates remote India from international remote', () => {
    expect(classifyLocation({ location: 'Remote - India' }).tier).toBe(4);
    expect(classifyLocation({ location: 'Remote', remote: true }).tier).toBe(6);
    expect(classifyLocation({ location: 'USA only', remote: true }).indiaEligible).toBe(false);
    expect(classifyLocation({ location: 'Worldwide', remote: true }).indiaEligible).toBe(true);
  });
  it('keeps hybrid jobs in their city tier', () => {
    const c = classifyLocation({ location: 'Ahmedabad (Hybrid)' });
    expect(c.tier).toBe(1);
    expect(c.workMode).toBe('hybrid');
  });
  it('does not confuse similar words', () => {
    expect(classifyLocation({ location: 'Anand, Gujarat' }).tier).toBe(3);
    expect(classifyLocation({ location: 'London, UK' }).tier).toBe(8);
    expect(classifyLocation({ location: 'EMEA', remote: true }).tier).toBe(6);
    expect(classifyLocation({ location: 'Remote - APAC', remote: true }).tier).toBe(4);
    expect(classifyLocation({ location: 'Berlin', description: 'We offer relocation support and visa sponsorship' }).relocation).toBe(true);
    expect(classifyLocation({ location: null }).tier).toBe(0);
    expect(classifyLocation({ location: '' }).workMode).toBe('unknown');
    expect(classifyLocation({ location: null, kind: 'freelance' }).tier).toBe(7);
    expect(classifyLocation({ location: 'Ahmedabad', kind: 'contract' }).tier).toBe(1);
    expect(classifyLocation({ location: 'Remote', remote: true, kind: 'freelance' }).tier).toBe(7);
  });
});

describe('skills extraction', () => {
  it('finds canonical skills with aliases', () => {
    const s = extractSkills('Strong in ReactJS, Node.js, NestJS and Postgres. Experience with Kafka and REST APIs.');
    expect(s).toEqual(expect.arrayContaining(['React.js', 'Node.js', 'NestJS', 'PostgreSQL', 'Kafka', 'REST APIs']));
  });
  it('does not match Java inside JavaScript', () => {
    const s = extractSkills('We use JavaScript and TypeScript');
    expect(s).toContain('JavaScript');
    expect(s).not.toContain('Java');
    expect(extractSkills('APIs in Node.js and Vue.js')).not.toContain('JavaScript');
    expect(extractSkills('Strong JS, Node.js')).toContain('JavaScript');
  });
});

describe('requirements', () => {
  const jd = `Senior Full Stack Engineer

Responsibilities:
- Build scalable REST APIs with Node.js and NestJS
- Develop React interfaces

Requirements:
- 3-5 years of experience
- MongoDB, PostgreSQL, TypeScript
- Bachelor's degree in Computer Science

Nice to have:
- Kafka, Docker`;
  it('splits required and preferred skills and years', () => {
    const r = extractRequirements('Senior Full Stack Engineer', jd);
    expect(r.requiredSkills).toEqual(expect.arrayContaining(['Node.js', 'NestJS', 'React.js', 'MongoDB', 'PostgreSQL', 'TypeScript']));
    expect(r.preferredSkills).toEqual(expect.arrayContaining(['Kafka', 'Docker']));
    expect(r.minYears).toBe(3);
    expect(r.maxYears).toBe(5);
    expect(r.seniority).toBe('senior');
    expect(r.degreeRequired).toBe(true);
    expect(r.responsibilities.length).toBeGreaterThan(0);
  });
  it('parses years variants', () => {
    expect(extractYears('Minimum 4 years of experience')).toEqual({ min: 4, max: null });
    expect(extractYears('2+ yrs')).toEqual({ min: 2, max: null });
    expect(extractYears('no requirement')).toEqual({ min: null, max: null });
  });
  it('detects seniority and salary', () => {
    expect(detectSeniority('Jr. React Developer')).toBe('junior');
    expect(detectSeniority('Tech Lead')).toBe('lead');
    expect(extractSalary('CTC 8 - 12 LPA')).toEqual({ min: 800000, max: 1200000, currency: 'INR', period: 'year' });
  });
});

describe('url + dedup', () => {
  it('canonicalizes urls', () => {
    expect(canonicalizeUrl('http://www.Example.com/jobs/1/?utm_source=x&b=2&a=1#frag')).toBe('https://example.com/jobs/1?a=1&b=2');
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
  });
  it('merges same source id and same url but not similar titles at different companies', () => {
    const a = { source: 'remotive', externalId: '1', title: 'React Developer', company: 'Acme', location: 'Remote', description: 'Build UI with React and TypeScript for our product team.' };
    expect(sameVacancy(a, { ...a })).toBe('source_id');
    expect(sameVacancy({ ...a, externalId: null, url: 'https://x.com/j?utm_source=a' }, { ...a, source: 'other', externalId: null, url: 'https://x.com/j' })).toBe('canonical_url');
    expect(sameVacancy({ ...a, externalId: null }, { ...a, source: 'b', externalId: null, company: 'Other Co' })).toBeNull();
    expect(sameVacancy({ ...a, externalId: null }, { ...a, source: 'b', externalId: null, company: 'Acme Pvt Ltd' })).toBe('content');
    expect(sameVacancy({ ...a, externalId: null }, { ...a, source: 'b', externalId: null, description: 'Totally different role working on Kubernetes infrastructure and Go services.' })).toBeNull();
  });
  it('fingerprints ignore company suffixes', () => {
    expect(jobFingerprint({ title: 'React.js Developer', company: 'Acme Technologies Pvt Ltd', location: 'Ahmedabad' })).toBe(
      jobFingerprint({ title: 'ReactJS Developer', company: 'Acme', location: 'ahmedabad' }),
    );
  });
});

describe('matching engine', () => {
  const profile: MatchProfileInput = {
    skills: ['React.js', 'Node.js', 'TypeScript', 'MongoDB', 'PostgreSQL', 'Kafka'].map((n) => ({ name: n, evidenceCount: 2, verified: true })).concat([{ name: 'NestJS', evidenceCount: 0, verified: false }]),
    totalYears: 4,
    seniority: 'mid',
    experienceTexts: [{ id: 'e1', label: 'Esparkbiz', text: 'Built REST APIs with Node.js, developed React interfaces, CRM modules, Kafka pipelines' }],
    projects: [{ id: 'p1', name: 'CRM 2.0', text: 'CRM with React, Node.js, Kafka, Debezium timeline', skills: ['React.js', 'Node.js', 'Kafka'] }],
    preferredTiers: [1, 2, 3, 4, 5, 6],
    preferredWorkModes: ['onsite', 'hybrid', 'remote'],
    hasDegree: true,
    certifications: [],
  };
  const job = (title: string, description: string, tier: 1 | 6 = 1) => ({
    title,
    description,
    locationTier: tier,
    workMode: 'onsite' as const,
    indiaEligible: true,
    requirements: extractRequirements(title, description),
  });
  it('scores a strong fit higher than a weak fit, deterministically', () => {
    const good = job('Full Stack Developer', 'Requirements:\n- 3+ years\n- React, Node.js, TypeScript, MongoDB\nResponsibilities:\n- Build REST APIs with Node.js\n- Develop React interfaces');
    const bad = job('Senior iOS Engineer', 'Requirements:\n- 8+ years\n- Swift, Kotlin, Java, Kubernetes, AWS\n', 6);
    const a = computeMatch(profile, good);
    const b = computeMatch(profile, bad);
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.score).toBeGreaterThanOrEqual(60);
    expect(computeMatch(profile, good).score).toBe(a.score);
    expect(a.factors.reduce((s, f) => s + f.weight, 0)).toBeCloseTo(100, 0);
    expect(b.missingSkills.length).toBeGreaterThan(0);
  });
  it('marks unverified skill matches', () => {
    const r = computeMatch(profile, job('NestJS Developer', 'Requirements:\n- NestJS, Node.js'));
    expect(r.unverifiedSkillMatches).toContain('NestJS');
  });
  it('scores an off-field role low even when one generic skill matches (regression from live data)', () => {
    const p2 = { ...profile, targetTitles: ['Full Stack AI Engineer', 'Jr Software Engineer'] };
    const csr = job('Customer Service Representative', 'We need a friendly agent to answer customer calls and update our CRM. 3+ years of customer support experience.');
    const dev = job('Full Stack Developer', 'Requirements:\n- 3+ years\n- React, Node.js, TypeScript, MongoDB\nResponsibilities:\n- Build REST APIs with Node.js');
    const a = computeMatch(p2, csr);
    expect(a.score).toBeLessThan(50);
    expect(a.reasonsNotToApply).toContain('The role appears to be outside your field.');
    expect(computeMatch(p2, dev).score).toBeGreaterThan(a.score + 25);
    expect(roleFit('Senior Backend Engineer', ['Full Stack AI Engineer'], 0).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Payments Operations Specialist', ['Full Stack AI Engineer'], 0).fit).toBe(0.3);
    // Engineering in another specialisation is not "your field" unless your targets or skills show it.
    const mine = ['React.js', 'Node.js', 'PostgreSQL', 'Docker'];
    for (const t of ['Android Engineer (APAC Remote)', 'SecOps Engineer', 'Technical Support Engineer 2', 'Senior Sales Compensation Engineer', 'Salesforce Developer III', 'Software Development Engineer in Test II', 'DevOps Engineer II', 'Threat Research Engineer', 'Deep Learning Research Engineer', 'Customer Experience Engineer', 'Technical Services Engineer', 'DevSecOps Engineer II', 'Ubuntu Linux Kernel Test Engineer', 'Product Manager II - AI', 'Senior Compliance Engineer', 'Senior Consulting Engineer']) {
      expect(roleFit(t, ['Full Stack Engineer'], 0, mine).fit, t).toBeLessThan(0.75);
    }
    expect(roleFit('Senior Backend Engineer', ['Full Stack Engineer'], 0, mine).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Forward Deployed Engineer', ['Full Stack Engineer'], 0, mine).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('React Native Engineer', ['Full Stack Engineer'], 0, [...mine, 'React Native']).fit).toBeGreaterThanOrEqual(0.9); // a skill shows the specialisation
    expect(roleFit('DevOps Engineer', ['DevOps Engineer'], 0, mine).fit).toBe(1);
    // Sharing generic words with a target ("react", "engineer", "ai") does not make another specialisation yours.
    expect(roleFit('Freelance React Native Developer', ['React Developer'], 5, mine).fit).toBeLessThan(0.75);
    expect(roleFit('Partner Solutions Engineer, AI Builder', ['Full Stack AI Engineer'], 5, mine).fit).toBeLessThan(0.75);
    // Other professions: the field comes from the user's targets, not from a software assumption.
    expect(roleFit('Senior Account Executive', ['Account Executive'], 0, ['Negotiation']).fit).toBe(1);
    expect(roleFit('Enterprise Sales Manager', ['Account Executive'], 0, []).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Senior Product Designer', ['UX Designer'], 0, ['Figma']).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Backend Engineer', ['UX Designer'], 0, ['Figma']).fit).toBeLessThan(0.75);
    expect(roleFit('Financial Analyst', ['Accountant'], 0, []).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Data Analyst', ['Full Stack AI Engineer'], 0, mine).fit).toBeLessThan(0.75); // a software target does not make data roles "yours"
    expect(roleFit('Staff Nurse', ['Registered Nurse'], 0, []).fit).toBe(1);
  });
  it('normalizes custom weights to 100', () => {
    const w = normalizeWeights({ skills: 60, experience: 0, projects: 0, responsibilities: 0, seniority: 0, location: 0, compensation: 0, other: 0 });
    expect(w.skills).toBe(100);
  });
});

describe('text helpers', () => {
  it('counts only figures a text states: not digits in ids, links, clock times or names', () => {
    expect(figuresIn('[exp:65a77f1c2b3d4e5f60718293] https://x.example/35/77 at 2026-03-22T11:35:50.077Z')).toEqual(['2026']);
    expect(figuresIn('since 2022-07', { days: true })).toEqual(['2022', '7']);
    expect(figuresIn('₹1,200, 35%, 10ms, 4.5 years, 30d, v2.5, 3.11.2, HL7, sha256, 35f1c')).toEqual(['1200', '35', '10', '4.5', '30', '3.11']);
  });
  it('an invented figure is caught even when its digits appear in a record id or a date', () => {
    expect(unsupportedClaims('Cut waiting time by 35% for 22 people.', '[ach:65a35f1c2b3d4e5f60718222] Rota, 2026-03-22')).toEqual(['35%', '22 people']);
    expect(unsupportedClaims('Cut waiting time by 35%.', 'Waiting time fell 35 percent')).toEqual([]);
  });
  it('strips html and chunks text', () => {
    expect(stripHtml('<p>Hello&nbsp;<b>world</b></p><script>x</script>')).toBe('Hello world');
    const chunks = chunkText('a '.repeat(2000), 500, 50);
    expect(chunks.length).toBeGreaterThan(2);
  });
});

describe('interviewer names', () => {
  it('reads people out of free text and leaves groups and roles out', () => {
    expect(interviewerNames('Priya Shah (CTO), Ravi Kumar and Ana-Maria O’Neil')).toEqual(['Priya Shah', 'Ravi Kumar', 'Ana-Maria O’Neil']);
    expect(interviewerNames('Priya Shah - Engineering; the hiring panel')).toEqual(['Priya Shah']);
    expect(interviewerNames('HR Team, Engineering Manager')).toEqual([]);
    expect(interviewerNames(null)).toEqual([]);
  });
});

describe('titles for the setup', () => {
  it('come from the latest role and the headline, never from a fixed list', () => {
    const roles = [{ title: 'Nursing Assistant', endDate: '2019-04' }, { title: 'Ward Nurse', startDate: '2019-05', current: true }];
    expect(titlesFromProfile('Clinic Manager | FIXTURE | Leeds', roles)).toEqual(['Ward Nurse', 'Clinic Manager']);
    expect(titlesFromProfile('ward nurse at FIXTURE Clinic', roles)).toEqual(['Ward Nurse']);
    expect(titlesFromProfile(null, [roles[0]])).toEqual(['Nursing Assistant']);
    expect(titlesFromProfile('I help teams to deliver better care for every patient', [])).toEqual([]);
    expect(titlesFromProfile(undefined, [])).toEqual([]);
  });
});

describe('web addresses from outside', () => {
  it('only http and https become a link', () => {
    expect(['https://example.com/a?b=1', ' http://example.com ', 'javascript:alert(1)', 'JAVASCRIPT:x//https://example.com', 'data:text/html,x', 'file:///etc/passwd', '//example.com', 'https://', '', null].map(webAddress)).toEqual(['https://example.com/a?b=1', 'http://example.com', null, null, null, null, null, null, null, null]);
  });
});
