# Goals, learning and interview practice (V3-M6, goals redesigned in R4, learning and interviews in R6)

Pages: **Goals & plans** (`/goals`; goals and the development plan on one page), **Learning** (`/learning`), **Interview Prep** (`/interviews`, `/interviews/:id`).

## Goals

A goal has a period (30 days, 90 days, 6 months, a year, or your own date), one or more **criteria**, and optional next steps.

| Criterion | Counts as reached when |
| --- | --- |
| A skill, shown by work | Confirmed work or a certificate shows the skill (`demonstrated` or `supported` in the Evidence Vault). You cannot tick it yourself. |
| A number | Your current value reaches the target. Falling targets work too. |
| Something to reach | You tick it. |

- **Progress** is the average of the criteria. Without criteria it is the share of finished steps. Without either it is "Not measured yet", never a guess.
- **Pace** compares progress with the time that has passed.
- **Reviews** keep your note, the progress on that day, and every moved date. A moved date stays visible.

## Development plan

`GET /growth/plan?role=&horizon=` compares the posts saved for a role with your confirmed records. Fixed rules, no AI.

- **Learn:** skills the posts name that you do not have, most employers first.
- **Show that you can:** skills in your profile that no confirmed work shows.
- **Beyond tools:** ten competencies such as leading people or working with clients, found by wording in the posts and in your records. English only.
- **Work that would show it:** a small addition to one of your own projects when it already uses related skills.
- **Three phases** with a milestone each. "Use as a goal" copies them into a goal that you can edit first.

**Export plan** saves it as Word, PDF or plain text.

CareerOS does **not** recommend courses. It cannot know which are good or still offered. It links only to a fixed list of official documentation. With an AI provider, "Spread over weeks" arranges the same plan by week; a skill, link or number that is not in the plan is refused (`checkRoadmap`).

## Learning

You add what you chose: course, book, documentation, video, tutorial, practice project, exercise. You can log time, units done and notes, and link it to a goal, a project and proof.

- Finishing something never makes a skill proven. "Add to profile" adds it as *self-reported*.
- **Revision:** 7, 21, 60 and 120 days after finishing you are asked whether you still remember. "Not well" starts again.
- **Certificates** are the certifications in your profile with their end dates.
- **Build plan from gaps:** choose a role and a time. The steps come from the skills that saved posts for this role name and your records do not show. Below five employers the page calls it a hint. You tick what you want; it goes under a goal, and the same step is never added twice. Links lead to official documentation only.
- **Study days:** choose weekdays and minutes. *This week* lists them and marks what you logged.

## Interviews

- **Questions** come from topics you choose, else the job's skills, else your own. A person without software topics gets no coding or system-design questions.
- **Mock interview:** one question at a time. Key points stay hidden, also in the API answer, until you have answered. **Practice** shows everything.
- **Rubric:** four points, each 0–4 with a reason.
  - Technical questions: covers what was asked, explains why, concrete example, length.
  - Other questions: tells it in order, your own part, concrete example, length.
- Every try is kept. The round's result uses your last answer to each question.
- Without AI, fixed rules look at how an answer is built. They do not check whether it is right. With AI you also get a stronger version built only from your confirmed facts.
- The result is **not** a prediction about any interview, and the page says so.
- **Read aloud** uses the browser's own voice. Nothing is recorded.
- **Voice:** "Use voice" writes down what you say through the browser. It asks first, because some browsers send the sound to their maker. CareerOS keeps no sound. The button is missing where the browser cannot do it.
- **Prep pack** (`/interviews`), one per interview, always the same for the same records:
  - company facts and research with sources;
  - what the post asks: what you meet, what is missing and whether you are learning it, years, and sentences about ownership, quoted;
  - up to six questions about the skills of the job, or about its tasks when no skill is known;
  - one exercise: system design for software work, else a task from the post;
  - your achievements that are ready and shareable, with what is missing in the story;
  - questions to ask them: your own, and suggestions.
- A round started from the pack asks exactly these questions.
- **Rounds:** interviews of one application are counted. Feedback you wrote down after one round is shown while you prepare the next.
- **After the interview:** what they asked, feedback, next steps, a follow-up date and the outcome. *Calendar file* saves the date as `.ics`; it invites nobody.

## Reminders

`growth_reminders` runs daily at 09:15:

- goals: 7 days before the date, past the date, review due;
- steps due within a day;
- revision due, and planned learning with no time logged for 10 days;
- certificates 60, 30 and 7 days before they end, and once when expired.

Each reminder is sent once. Switch the rule off under **Automation**, or the type off under **Settings**.
