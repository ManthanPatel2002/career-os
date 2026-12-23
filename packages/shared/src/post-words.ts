/** Word lists for reading hiring posts. They cover many professions; a word that is missing here makes a value less sure, not wrong. */

const words = (s: string) => new Set(s.split(/[\s|]+/).filter(Boolean));
const lines = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean);

/** The last word of a job title. */
export const ROLE_HEADS = words(`
developer engineer dev programmer coder architect designer tester administrator admin analyst scientist researcher consultant specialist strategist
manager lead leader head director officer executive coordinator supervisor superintendent controller planner scheduler assistant associate intern trainee apprentice fellow
advocate evangelist writer copywriter editor translator interpreter proofreader journalist author illustrator animator artist photographer videographer producer
accountant bookkeeper auditor examiner cashier teller banker underwriter actuary broker economist
nurse doctor physician surgeon dentist pharmacist physiotherapist therapist psychologist counsellor counselor technician technologist radiographer paramedic midwife caregiver nanny dietitian nutritionist veterinarian optometrist
teacher tutor lecturer professor instructor trainer coach principal librarian faculty educator
lawyer advocate paralegal attorney solicitor notary
chef cook baker waiter waitress barista bartender steward housekeeper receptionist concierge butler helper cleaner maid porter
driver pilot courier rider dispatcher picker packer loader storekeeper
electrician plumber carpenter welder fitter machinist turner painter mason mechanic operator foreman labourer laborer tailor
guard watchman gardener farmer agronomist
salesperson salesman telecaller telemarketer recruiter merchandiser buyer purchaser
beautician hairdresser stylist barber model actor singer musician dancer
surveyor draftsman estimator inspector geologist chemist biologist physicist statistician
moderator representative agent secretary clerk typist custodian promoter organizer planner facilitator
cto ceo cfo coo ciso sre sde sdet dba devops tpm
`);

/** Words in small letters that may stand before the last word of a title. */
export const ROLE_MODIFIERS = words(`
senior sr junior jr mid mid-level entry-level lead principal staff chief head deputy assistant associate founding
full-stack fullstack full stack front-end frontend front end back-end backend back web mobile app software hardware cloud data database network system systems security cyber embedded firmware platform infrastructure site reliability support technical it qa test automation quality assurance
react react.js reactjs node node.js nodejs next.js vue vue.js angular python java javascript typescript php laravel wordpress shopify magento webflow flutter kotlin swift ios android golang rust ruby rails django unity unreal salesforce sap .net dotnet mern mean devops ml ai machine learning deep vision nlp genai solidity blockchain
ui ux ui/ux ux/ui product graphic visual logo brand motion interior fashion game 3d video content creative art
project program business operations office store warehouse logistics supply chain procurement purchase inventory delivery
sales marketing digital social media seo growth performance community customer client account success service relationship development public relations communications event travel
finance financial tax audit accounts payroll credit risk investment legal compliance hr human resources talent people admin administrative executive personal data-entry entry
medical clinical dental lab laboratory nursing staff physio primary secondary high school nursery kindergarten preschool math maths science english music dance yoga zumba sports gym fitness special education
civil mechanical electrical electronics chemical structural design production process maintenance manufacturing industrial automobile automotive site safety environmental
kitchen pastry sous head hotel restaurant house security truck bus car van forklift machine computer field night research policy voice
`);

/** Words before a title that describe the offer, not the job. */
export const TITLE_NOISE = words(`
freelance freelancer contract contractual contractor part-time parttime full-time fulltime part-timer permanent temporary remote hybrid onsite on-site offline online urgent urgently immediate experienced skilled talented passionate motivated dedicated good great awesome amazing reliable creative-minded unpaid paid first new next own dedicated young enthusiastic smart proactive self-motivated competent qualified professional multiple several few some more additional two three four five six 1 2 3 4 5 6 7 8 9 10 our the a an my one
`);

/** Capitalised words that never belong to a title or a company name. */
export const NOT_A_NAME = words(`
we i our my the a an is are was were be hiring hire hired urgent urgently urgently required requirement requirements need needs needed wanted want looking seeking searching open opening openings position positions role roles job jobs vacancy vacancies vacant designation post profile alert immediate join joining joiner joiners now today hello hi hey dear greetings happy good morning evening everyone all team friends folks connections network linkedin
location experience exp salary ctc skills skill qualification education company notice period type duration stipend budget contact email mail call whatsapp phone apply interested please kindly send share dm drop for with and or in at on to of from by as this that these those it if you your who what where when why how
remote hybrid onsite on-site wfh wfo freelance freelancer contract full-time part-time fulltime parttime update edit closed new hiring! monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december
mandatory must immediate only details description responsibilities about work based looking comment tag exciting opportunity opportunities currently also here there not no yes thanks thank congratulations ltd founder recruiter
`);

/** Regions and countries. Two and three letters count only in capitals. */
export const COUNTRIES = lines(`
India|United States|USA|US|United Kingdom|UK|England|Scotland|Wales|Ireland|Germany|France|Spain|Portugal|Italy|Netherlands|Belgium|Switzerland|Austria|Poland|Sweden|Norway|Denmark|Finland|Estonia|Lithuania|Latvia|Czech Republic|Romania|Bulgaria|Greece|Hungary|Ukraine|Turkey|Israel|United Arab Emirates|UAE|Saudi Arabia|KSA|Qatar|Kuwait|Oman|Bahrain|Egypt|Kenya|Nigeria|Ghana|South Africa|Pakistan|Bangladesh|Sri Lanka|Nepal|Singapore|Malaysia|Indonesia|Philippines|Vietnam|Thailand|Japan|South Korea|China|Hong Kong|Taiwan|Australia|New Zealand|Canada|Mexico|Brazil|Argentina|Chile|Colombia|Peru
`);
export const REGIONS = lines('Europe|EU|EMEA|APAC|LATAM|North America|Latin America|South America|Middle East|GCC|Asia|Africa|Worldwide|Gulf|Gujarat|Maharashtra|Karnataka|Tamil Nadu|Kerala|Telangana|Rajasthan|Punjab|Haryana|Uttar Pradesh|Madhya Pradesh|West Bengal|California|Texas|Florida|Bavaria|Ontario|Delhi NCR|NCR');
export const CITIES = lines(`
Ahmedabad|Gandhinagar|Surat|Vadodara|Baroda|Rajkot|Bhavnagar|Jamnagar|Junagadh|Anand|Nadiad|Mehsana|Bharuch|Ankleshwar|Vapi|Navsari|Morbi|Gandhidham|Valsad|Kalol|Bhuj|Godhra|Palanpur|Himmatnagar|GIFT City|Sanand
Mumbai|Navi Mumbai|Thane|Pune|Nagpur|Nashik|Aurangabad|Kolhapur|Solapur|Bhiwandi|Bangalore|Bengaluru|Mysore|Mysuru|Mangalore|Hubli|Hyderabad|Secunderabad|Visakhapatnam|Vizag|Vijayawada|Warangal|Chennai|Coimbatore|Madurai|Trichy|Salem|Hosur|Kochi|Cochin|Thiruvananthapuram|Trivandrum|Kozhikode|Calicut|New Delhi|Delhi|Noida|Greater Noida|Gurgaon|Gurugram|Faridabad|Ghaziabad|Meerut|Agra|Lucknow|Kanpur|Varanasi|Prayagraj|Jaipur|Udaipur|Jodhpur|Kota|Ajmer|Indore|Bhopal|Gwalior|Jabalpur|Raipur|Kolkata|Howrah|Siliguri|Bhubaneswar|Cuttack|Patna|Ranchi|Jamshedpur|Guwahati|Chandigarh|Mohali|Panchkula|Ludhiana|Amritsar|Jalandhar|Dehradun|Haridwar|Shimla|Jammu|Srinagar|Goa|Panaji|Puducherry|Pondicherry
New York|NYC|San Francisco|Los Angeles|San Diego|San Jose|Seattle|Portland|Austin|Dallas|Houston|Boston|Chicago|Denver|Atlanta|Miami|Philadelphia|Washington DC|Detroit|Phoenix|Toronto|Vancouver|Montreal|Ottawa|Calgary|Waterloo|Edmonton|Mexico City|São Paulo|Buenos Aires|Bogotá|Santiago|Lima
London|Manchester|Birmingham|Edinburgh|Glasgow|Bristol|Leeds|Liverpool|Cambridge|Oxford|Dublin|Cork|Berlin|Munich|München|Hamburg|Frankfurt|Cologne|Köln|Stuttgart|Düsseldorf|Leipzig|Paris|Lyon|Madrid|Barcelona|Valencia|Lisbon|Porto|Rome|Milan|Amsterdam|Rotterdam|Utrecht|Eindhoven|Brussels|Antwerp|Zurich|Zürich|Geneva|Basel|Vienna|Warsaw|Krakow|Wroclaw|Prague|Budapest|Bucharest|Sofia|Athens|Stockholm|Gothenburg|Oslo|Copenhagen|Helsinki|Tallinn|Vilnius|Riga|Kyiv|Istanbul|Tel Aviv
Dubai|Abu Dhabi|Sharjah|Doha|Riyadh|Jeddah|Dammam|Muscat|Manama|Kuwait City|Cairo|Nairobi|Lagos|Accra|Cape Town|Johannesburg|Karachi|Lahore|Islamabad|Dhaka|Colombo|Kathmandu|Kuala Lumpur|Jakarta|Manila|Ho Chi Minh City|Hanoi|Bangkok|Tokyo|Osaka|Seoul|Shanghai|Beijing|Shenzhen|Taipei|Sydney|Melbourne|Brisbane|Perth|Adelaide|Canberra|Auckland|Wellington
`.trim().replace(/\n/g, '|'));

/**
 * Skills that hiring posts name and that the skill list for formal jobs does not hold. They are kept apart, so the scores of
 * formal jobs stay as they are.
 */
export const POST_SKILLS: Record<string, string> = {
  Flutter: 'flutter', Dart: 'dart', Kotlin: 'kotlin', Swift: 'Swift\\b(?=\\W*(?:$|[,)/.]|and|ui|or))', SwiftUI: 'swiftui', 'Objective-C': 'objective[- ]c', 'React Native': 'react[- ]native', Firebase: 'firebase',
  Rust: 'Rust', Ruby: 'Ruby', 'Ruby on Rails': '(?:ruby on )?rails', 'C++': 'c\\+\\+', 'Embedded C': 'embedded c', RTOS: 'rtos', 'Spring Boot': 'spring ?boot', Hibernate: 'hibernate', RxJS: 'rxjs', jQuery: 'jquery', Bootstrap: 'Bootstrap',
  WordPress: 'word ?press', Shopify: 'shopify', Magento: 'magento', Webflow: 'webflow', Selenium: 'selenium', Terraform: 'terraform', Ansible: 'ansible', Unity: 'Unity', Solidity: 'solidity', Snowflake: 'snowflake', Spark: '(?:apache |py)spark', Airflow: 'airflow', Tally: '[Tt]ally|TALLY',
  Salesforce: 'salesforce', SAP: 'SAP', AutoCAD: 'auto ?cad', SolidWorks: 'solid ?works', Revit: 'revit', SketchUp: 'sketch ?up', CATIA: 'catia', 'After Effects': 'after effects', 'Premiere Pro': 'premiere(?: pro)?', CorelDRAW: 'corel ?draw', Canva: 'canva',
  Oracle: 'Oracle', 'SQL Server': '(?:ms |microsoft )?sql server', 'API testing': 'api testing', 'Manual Testing': 'manual testing', CCNA: 'ccna', GST: 'GST(?= (?:filing|returns?|compliance))',
};
/** Skills in the list for formal jobs whose other names are ordinary words in a post. They count only when written as a name. */
export const PLAIN_WORDS: Record<string, RegExp> = {
  'Express.js': /\bExpress(?:\.?js)?\b|express\.?js/, 'REST APIs': /\bREST\b|\brest(?:ful)? ?apis?\b/i, 'Role-Based Access Control': /\brbac\b|role[- ]based/i, Docker: /\bdocker\b/i, 'Real-time Systems': /real[- ]?time (?:systems?|applications?|apps?|data)/i, Flink: /flink/i, SIP: /\bSIP\b|voip/i, Prototyping: /prototyping/i,
};
/** One word for a set of skills. */
export const STACKS: Record<string, string[]> = { MERN: ['MongoDB', 'Express.js', 'React.js', 'Node.js'], MEAN: ['MongoDB', 'Express.js', 'Angular', 'Node.js'], MEVN: ['MongoDB', 'Express.js', 'Vue.js', 'Node.js'], PERN: ['PostgreSQL', 'Express.js', 'React.js', 'Node.js'], LAMP: ['Linux', 'MySQL', 'PHP'] };
