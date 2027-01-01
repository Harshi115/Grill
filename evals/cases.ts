// Five invented resumes with known answers. Each case is a trap the scorer has to get right.
// "has" must not be reported missing anywhere. "lacks" must be reported missing.
export interface EvalCase { name: string; resume: string; job: string; has: string[]; lacks: string[] }

export const cases: EvalCase[] = [
  {
    name: "Either/or skills and equivalent tools",
    resume: `Sam Sample
sam@example.com | +91 98765 43210
SKILLS
TypeScript, React, Node.js, Jest, Git
EXPERIENCE
Frontend Developer, Demo Ltd, 2021 - 2025
- Built React and TypeScript features used by 300 shops
- Wrote unit and integration tests with Jest
- Set up a GitHub Actions pipeline that tests every push
EDUCATION
BSc Computer Science, Example University, 2021`,
    job: `Frontend Engineer at Northwind Example
Requirements
- 3+ years with React and TypeScript
- Unit and integration testing (Jest or Vitest)
- Experience with CI/CD
- Experience with GraphQL
- Experience with Docker`,
    has: ["React", "TypeScript", "Jest", "Vitest", "CI/CD"], lacks: ["GraphQL", "Docker"]
  },
  {
    name: "JavaScript is not Java",
    resume: `Alex Example
alex@example.com | +91 98765 43211
SKILLS
JavaScript, Node.js, Express, MongoDB, Git
EXPERIENCE
Backend Developer, Sample Shop, 2022 - 2025
- Built JavaScript services with Node.js and Express
- Stored product data in MongoDB
EDUCATION
BCA, Demo College, 2022`,
    job: `Backend Developer at Example Bank
Requirements
- Strong Java skills
- Experience with Spring Boot
- Experience with MongoDB
- Good knowledge of Git`,
    has: ["MongoDB", "Git"], lacks: ["Java", "Spring Boot"]
  },
  {
    name: "Misspelled and alternative names in the posting",
    resume: `Priya Placeholder
priya@example.com | +91 98765 43212
SKILLS
Python, PostgreSQL, Kubernetes, Redis
EXPERIENCE
Data Engineer, Demo Analytics, 2020 - 2025
- Built Python pipelines that load 2 million rows a day into PostgreSQL
- Deployed the pipelines on Kubernetes
EDUCATION
BTech, Example Institute, 2020`,
    job: `Data Engineer at Example Logistics
Requirements
- 3+ years of Python
- Postgres SQL
- Experience running services on K8s
- Experience with Apache Kafka
- Experience with Airflow`,
    has: ["Python", "PostgreSQL", "Kubernetes"], lacks: ["Kafka", "Airflow"]
  },
  {
    name: "A job outside software",
    resume: `Jordan Dummy
jordan@example.com | +91 98765 43213
SKILLS
SEO, Google Analytics, Canva, Copywriting
EXPERIENCE
Marketing Executive, Demo Foods, 2021 - 2025
- Wrote blog posts and improved SEO, raising monthly visits from 4,000 to 15,000
- Reported campaign results each week with Google Analytics
EDUCATION
BBA Marketing, Example University, 2021`,
    job: `Digital Marketing Specialist at Example Travel
Requirements
- Hands-on SEO experience
- Experience with Google Analytics
- Strong copywriting
- Experience with Salesforce
- Experience managing Google Ads budgets`,
    has: ["SEO", "Google Analytics", "copywriting"], lacks: ["Salesforce", "Google Ads"]
  },
  {
    name: "A weak match must look weak",
    resume: `Taylor Test
taylor@example.com | +91 98765 43214
SKILLS
Python, Linux, Docker, Git
PROJECTS
Notes App
- Built a notes app in Python and packaged it with Docker
EDUCATION
BSc Computer Science, Example University, 2026`,
    job: `Senior DevOps Engineer at Example Cloud
Requirements
- Kubernetes in production
- Infrastructure as code with Terraform
- AWS or Azure
- Linux administration
- Docker
- Monitoring with Prometheus`,
    has: ["Linux", "Docker"], lacks: ["Kubernetes", "Terraform", "AWS", "Azure", "Prometheus"]
  }
];
