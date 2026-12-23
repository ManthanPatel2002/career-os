/** Six invented persons for tests. No real person, company or address. Never part of the app. */
import { buildResume, type ItemFacts, type ResumeContent, type ResumeDocument, type ResumeFacts, type ResumePerson } from '@careeros/shared';

type Item = Partial<ItemFacts> & { title: string };
interface Sample { person: ResumePerson; summary: string; skills: Record<string, string[]>; experience?: Item[]; projects?: Item[]; education?: Item[]; certifications?: Item[]; extras?: Item[]; content?: Partial<ResumeContent> }
export interface BuiltSample { content: ResumeContent; facts: ResumeFacts; document: ResumeDocument }

function build(s: Sample): BuiltSample {
  const items: ResumeFacts['items'] = {};
  let n = 0;
  const put = (xs: Item[] | undefined, type: string) => (xs ?? []).map((x) => ((items[`${type}${++n}`] = { type, bullets: [], verification: 'verified', ...x }), `${type}${n}`));
  const content: ResumeContent = {
    name: 'Sample', summary: s.summary, skills: Object.values(s.skills).flat(), skillGroups: Object.entries(s.skills).map(([name, list]) => ({ name, items: list })),
    experienceIds: put(s.experience, 'experience'), projectIds: put(s.projects, 'project'), educationIds: put(s.education, 'education'), certificationIds: put(s.certifications, 'certification'), extraIds: put(s.extras, 'extra'),
    ...s.content,
  };
  for (const [id, f] of Object.entries(items)) {
    if (f.type === 'project') (content.links ??= {})[id] = ['repoUrl', 'demoUrl', 'url'];
    if (f.type === 'project' || f.details?.teamSize) (content.details ??= {})[id] = ['role', 'teamSize', 'technologies'];
  }
  const facts = { person: s.person, items };
  return { content, facts, document: buildResume(content, facts, { confirmed: () => true, skills: content.skills.map((title) => ({ title })) }).document };
}

export const SAMPLES: Record<string, BuiltSample> = {
  entry: build({
    person: { fullName: 'Amélie Fournier-Okafor', headline: 'Business graduate', email: 'amelie@example.com', phone: '+44 1632 960001', city: 'Leeds', country: 'United Kingdom', links: { linkedin: 'https://www.linkedin.com/in/example-amelie' } },
    summary: 'Business graduate with two summers in customer service and a dissertation on small shops. Looking for a first role in operations.',
    skills: { Office: ['Excel', 'PowerPoint'], Working: ['Customer service', 'Stock control', 'Presenting'] },
    experience: [{ title: 'Shop assistant (summer)', organization: 'Example Garden Centre', location: 'Leeds', startDate: '2024-06', endDate: '2024-09', bullets: ['Served about 60 customers a day and took orders by phone.', 'Counted stock each Friday and reported what was missing.'] }],
    projects: [{ title: 'Dissertation: Why small shops close', startDate: '2024-10', endDate: '2025-04', skills: ['Excel'], bullets: ['Interviewed 14 shop owners and compared their answers with public figures.', 'Presented the result to a panel of three lecturers.'] }],
    education: [{ title: 'BA Business Management', organization: 'Example University', location: 'Leeds', startDate: '2022-09', endDate: '2025-06', level: 'Upper second class' }, { title: 'A-levels: Economics, French, Mathematics', organization: 'Example College', startDate: '2020-09', endDate: '2022-06' }],
    extras: [{ title: 'Food bank driver', category: 'volunteering', organization: 'Example Charity', startDate: '2023-01', current: true, description: 'Two evenings a month.' }, { title: 'French', category: 'language', level: 'native' }, { title: 'Igbo', category: 'language', level: 'conversational' }],
  }),
  developer: build({
    person: { fullName: 'Łukasz Wiśniewski', headline: 'Backend Developer', email: 'lukasz@example.com', phone: '+48 600 000 000', location: 'Kraków, Poland', links: { linkedin: 'https://www.linkedin.com/in/example-lukasz', github: 'https://github.com/example-lukasz' } },
    summary: 'Backend developer with six years of work on payment systems. Writes small services that are easy to test and easy to replace.',
    skills: { Languages: ['TypeScript', 'Python', 'SQL'], Backend: ['Node.js', 'NestJS', 'PostgreSQL', 'Redis'], Tools: ['Docker', 'GitHub Actions', 'Linux'] },
    experience: [
      { title: 'Backend Developer', organization: 'Example Payments sp. z o.o.', location: 'Kraków', startDate: '2021-03', current: true, details: { teamSize: 6 }, bullets: ['Cut the time of the nightly settlement from 4 hours to 35 minutes by reading the ledger in batches.', 'Moved 11 services from hand-made scripts to one pipeline, so that a release takes 12 minutes.', 'Wrote the retry rules for card payments: requests → queue → bank, with one key per payment.'] },
      { title: 'Junior Developer', organization: 'Example Software House', location: 'Łódź', startDate: '2019-01', endDate: '2021-02', bullets: ['Built the reporting module of a booking system used by 40 hotels.', 'Added tests to an old code base, from 12% to 71% of the lines.'] },
    ],
    projects: [{ title: 'ledger-check', skills: ['TypeScript', 'PostgreSQL'], startDate: '2023-02', endDate: '2023-08', details: { role: 'Author', repoUrl: 'https://github.com/example-lukasz/ledger-check' }, bullets: ['Command line tool that finds bookings without a counterpart.'] }],
    education: [{ title: 'MSc Computer Science', organization: 'Example University of Technology', startDate: '2014-10', endDate: '2019-06' }],
    certifications: [{ title: 'Example Cloud Associate', organization: 'Example Cloud', startDate: '2022-05', expiresAt: '2028-05', url: 'https://example.com/cert/123' }],
  }),
  fullstack: build({
    person: { fullName: 'Priya Example-Nair', headline: 'Full-Stack Developer', email: 'priya@example.com', phone: '+91 00000 00000', location: 'Pune, Maharashtra, India', links: { linkedin: 'https://www.linkedin.com/in/example-priya', github: 'https://github.com/example-priya', portfolio: 'https://priya.example.com' } },
    summary: 'Full-stack developer who takes a feature from the first drawing to the running system. Four years with React and Node.js in teams of three to eight people.',
    skills: { Frontend: ['React', 'Next.js', 'TypeScript', 'Tailwind CSS'], Backend: ['Node.js', 'Express.js', 'MongoDB'], 'Cloud and tools': ['AWS', 'Docker', 'Playwright'] },
    experience: [
      { title: 'Full-Stack Developer', organization: 'Example Logistics Pvt. Ltd.', location: 'Pune', startDate: '2022-07', current: true, details: { teamSize: 8 }, bullets: ['Built the tracking page that 1,200 drivers open every day.', 'Saved ₹4,50,000 a year by moving pictures to cheaper storage.', 'Raised the accessibility score of the order form from 61 to 98 and tested it with a keyboard and a screen reader.'] },
      { title: 'Web Developer', organization: 'Example Web Studio', location: 'Nashik', startDate: '2020-06', endDate: '2022-06', bullets: ['Delivered 14 websites for schools and clinics.', 'Wrote the shared set of 30 components that the studio still uses.'] },
    ],
    projects: [
      { title: 'Rasoi', skills: ['Next.js', 'MongoDB'], startDate: '2024-01', current: true, details: { role: 'Design and code', repoUrl: 'https://github.com/example-priya/rasoi', demoUrl: 'https://rasoi.example.com' }, bullets: ['Recipe planner in Hindi (हिन्दी) and English.', 'Works without a network and sends changes later.'] },
      { title: 'Bus times', skills: ['React'], startDate: '2023-03', endDate: '2023-05', details: { repoUrl: 'https://github.com/example-priya/bus-times' }, bullets: ['Shows the next three buses from open data.'] },
    ],
    education: [{ title: 'B.E. Information Technology', organization: 'Example College of Engineering', location: 'Pune', startDate: '2016-08', endDate: '2020-05', level: '8.4 / 10' }],
    extras: [{ title: 'Winner, Example Hackathon', category: 'award', organization: 'Example Foundation', startDate: '2023-11' }],
  }),
  senior: build({
    person: { fullName: 'Marcus Example', headline: 'Principal Engineer', email: 'marcus@example.com', phone: '+1 555 010 0199', location: 'Portland, OR, United States', links: { linkedin: 'https://www.linkedin.com/in/example-marcus', website: 'https://marcus.example.com' } },
    summary: 'Engineer with 18 years in storage and streaming systems, the last seven leading groups of up to 25 people. Known for plans that survive the first month, and for leaving systems that others can run.',
    skills: { Languages: ['Go', 'Java', 'Rust', 'Python'], Systems: ['Kafka', 'Kubernetes', 'PostgreSQL', 'Terraform'], Leading: ['Technical strategy', 'Hiring', 'Mentoring', 'Incident command'] },
    experience: [
      ['Principal Engineer', 'Example Streaming Inc.', '2020-02', null, 25], ['Staff Engineer', 'Example Storage Corp.', '2016-04', '2020-01', 9], ['Senior Engineer', 'Example Storage Corp.', '2012-09', '2016-03', 6], ['Software Engineer', 'Example Telecom', '2007-06', '2012-08', 5],
    ].map(([title, organization, startDate, endDate, teamSize], i) => ({
      title: String(title), organization: String(organization), location: 'Portland, OR', startDate: String(startDate), endDate: endDate as string | null, current: !endDate, details: { teamSize: Number(teamSize) },
      bullets: [`Planned and led the move of ${40 + i * 10} services to a new platform over ${6 + i} quarters, with no day of lost data and a written way back for every single step of it.`, `Set up on-call rules for ${3 + i} teams; the number of pages at night fell from ${30 - i} to ${4 + i} a month.`, `Reviewed designs each week and wrote ${12 + i} guides that new colleagues read in their first days.`, `Interviewed ${50 + i * 7} candidates and trained ${5 + i} interviewers.`, `Agreed the budget of year ${2020 - i * 4} with finance and stayed ${3 + i}% below it.`],
    })),
    education: [{ title: 'BSc Computer Engineering', organization: 'Example State University', startDate: '2003-09', endDate: '2007-05' }],
    extras: [{ title: 'Method for ordered delivery in partitioned logs', category: 'patent', organization: 'US 0,000,000', startDate: '2018-03' }, { title: 'Example Storage Conference: "Boring on purpose"', category: 'conference', startDate: '2022-10' }, { title: 'Chair, Women and Allies in Systems', category: 'leadership', organization: 'Example Streaming Inc.', startDate: '2021-01', current: true }],
    content: { language: 'en-US', country: 'United States', skillGroups: null },
  }),
  freelance: build({
    person: { fullName: 'Zoë Müller', headline: 'Freelance photographer and picture editor', email: 'zoe@example.com', phone: '+49 30 000000', city: 'Berlin', country: 'Germany', links: { portfolio: 'https://zoe.example.com' }, otherLinks: [{ label: 'Pictures', url: 'https://example.com/zoe' }] },
    summary: 'Photographer for food and small companies. Takes a job from the first call to the printed picture.\nWorks in German and English.',
    skills: { Photography: ['Food photography', 'Portrait', 'Studio light'], Tools: ['Adobe Photoshop', 'Adobe Lightroom'] },
    experience: [{ title: 'Freelance photographer', organization: 'Self-employed', location: 'Berlin', startDate: '2018-05', current: true, employmentType: 'freelance', bullets: ['Worked for 34 clients, 19 of them more than once.', 'Delivered 90% of the jobs before the agreed day.', 'Trained four assistants.'] }],
    projects: [
      { title: 'Cookbook “Süß & salzig”', organization: 'Example Verlag', startDate: '2024-02', endDate: '2024-07', bullets: ['Took 120 pictures in eleven days.', 'Chose paper and colours together with the printer.'], details: { demoUrl: 'https://zoe.example.com/cookbook' } },
      { title: 'Shop pictures', organization: 'Example Bäckerei', startDate: '2023-09', endDate: '2023-10', bullets: ['Made 60 product pictures in one style that the shop can repeat by itself.'] },
    ],
    education: [{ title: 'Apprenticeship in photography', organization: 'Example Fachschule', startDate: '2014-08', endDate: '2017-07' }],
    extras: [{ title: 'Deutsch', category: 'language', level: 'C2' }, { title: 'English', category: 'language', level: 'C1' }],
  }),
  academic: build({
    person: { fullName: 'Dr Eleni Παπαδοπούλου-Example', headline: 'Lecturer in Marine Biology', email: 'eleni@example.com', phone: '+30 210 0000000', location: 'Athens, Greece', links: { website: 'https://eleni.example.com' } },
    summary: 'Marine biologist who studies seagrass (Posidonia oceanica) and how warm summers change it. Teaches field methods and statistics.',
    skills: { Methods: ['Scientific diving', 'DNA sequencing', 'Statistics'], Software: ['R', 'QGIS', 'Python'], Teaching: ['Course design', 'Supervision'] },
    experience: [
      { title: 'Lecturer', organization: 'Example University of Athens', location: 'Athens', startDate: '2019-09', current: true, bullets: ['Teaches two courses a year with 80 and 25 students.', 'Supervises three doctoral students.', 'Runs the dive station: 140 safe dives a year at 4–18 °C.'] },
      { title: 'Postdoctoral researcher', organization: 'Example Institute for the Sea', location: 'Kiel', startDate: '2015-10', endDate: '2019-08', bullets: ['Measured 62 meadows in five countries with β-diversity ≥ 0.4 as the limit.', 'Wrote the data plan that the group still uses.'] },
    ],
    education: [{ title: 'PhD Marine Biology', organization: 'Example University of Crete', startDate: '2010-10', endDate: '2015-07', description: 'Thesis: Seagrass under heat.' }, { title: 'MSc Oceanography', organization: 'Example University of Crete', startDate: '2008-10', endDate: '2010-06' }, { title: 'BSc Biology', organization: 'Example University of Patras', startDate: '2004-10', endDate: '2008-06' }],
    extras: [
      ...['Heat and seagrass in five bays', 'Counting shoots from the air', 'A cheap light meter for divers', 'Why meadows come back late', 'Seeds that travel 200 km', 'Old maps, new meadows', 'Sulphide in summer sediment', 'What fish tell about grass', 'Genetic clones along one coast', 'Storms and the edge of a meadow', 'Shade nets as a test of light', 'Anchors, chains and scars', 'Forty years of leaf length', 'Bacteria on young leaves', 'Planting by hand: 3,000 shoots later', 'A model of slow recovery'].map((title, i) => ({ title, category: 'publication', organization: `Example Journal of the Sea ${40 - i}(${(i % 4) + 1}), ${100 + i * 13}–${111 + i * 13}`, startDate: String(2025 - Math.floor(i / 2)), url: `https://doi.example.com/10.0000/sea.${1000 + i}` })),
      ...['Warm summers, thin meadows', 'Diving with students', 'Open data for small groups', 'Seagrass and carbon', 'Teaching statistics with fish'].map((title, i) => ({ title, category: 'conference', organization: `Example Marine Meeting, ${['Split', 'Lisbon', 'Gdańsk', 'Malmö', 'Brest'][i]}`, startDate: String(2024 - i) })),
      ...['Field methods (BSc, year 2)', 'Statistics with R (MSc)', 'Scientific diving course', 'Doctoral writing group'].map((title, i) => ({ title, category: 'teaching', organization: 'Example University of Athens', startDate: String(2019 + i), current: true, description: `${10 + i * 5} hours a term, with exam.` })),
      { title: 'Seagrass Watch', category: 'research', organization: 'Example Research Fund, €180,000', startDate: '2022-01', endDate: '2025-12', description: 'Principal investigator, four partners.' },
      { title: 'Heat Atlas', category: 'research', organization: 'Example Foundation, €45,000', startDate: '2018-01', endDate: '2019-12', description: 'Co-investigator.' },
      { title: 'Early Career Prize', category: 'award', organization: 'Example Society for Marine Science', startDate: '2017-05' },
      { title: 'Example Society for Marine Science', category: 'membership', startDate: '2012-01', current: true },
      { title: 'Greek', category: 'language', level: 'native' }, { title: 'English', category: 'language', level: 'C2' }, { title: 'German', category: 'language', level: 'B1' },
    ],
    content: { order: ['summary', 'education', 'experience', 'research', 'publication', 'conference', 'teaching', 'award', 'skills', 'membership', 'language'], design: { pageNumbers: true, dateStyle: 'long' } },
  }),
};
