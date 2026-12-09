interface Rate {
  hourlyRate: { amount: number; currency: string };
  startsOn: string;
}

interface TaskRate extends Rate {
  task: { id: string; name: string };
}

export interface ListedRate extends Rate {
  applies: boolean;
}

export function rateHistoryOf(project: { rates: Rate[]; taskRates: TaskRate[] }, today: string) {
  const projectRates = newestFirst(project.rates);
  const appliesOnProject = projectRates.find((rate) => rate.startsOn <= today) ?? projectRates.at(-1);
  const tasks = new Map<string, { task: TaskRate["task"]; rates: Rate[] }>();
  for (const { task, ...rate } of project.taskRates) {
    const group = tasks.get(task.id) ?? { task, rates: [] };
    group.rates.push(rate);
    tasks.set(task.id, group);
  }
  return {
    project: projectRates.map((rate) => ({ ...rate, applies: rate === appliesOnProject })),
    byTask: [...tasks.values()]
      .toSorted((a, b) => a.task.name.localeCompare(b.task.name))
      .map(({ task, rates }) => {
        const sorted = newestFirst(rates);
        const applying = sorted.find((rate) => rate.startsOn <= today);
        return { task, rates: sorted.map((rate) => ({ ...rate, applies: rate === applying })) };
      }),
  };
}

function newestFirst<T extends Rate>(rates: T[]) {
  return rates.toSorted((a, b) => b.startsOn.localeCompare(a.startsOn));
}
