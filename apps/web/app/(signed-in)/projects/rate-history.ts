interface Rate {
  hourlyRate: { amount: number; currency: string };
  startsOn: string;
}

interface Named {
  id: string;
  name: string;
}

interface TaskRate extends Rate {
  task: Named;
}

interface MemberRate extends Rate {
  person: Named;
}

export interface ListedRate extends Rate {
  applies: boolean;
}

export function rateHistoryOf(project: { rates: Rate[]; taskRates: TaskRate[]; memberRates: MemberRate[] }, today: string) {
  const projectRates = newestFirst(project.rates);
  const appliesOnProject = projectRates.find((rate) => rate.startsOn <= today) ?? projectRates.at(-1);
  return {
    project: projectRates.map((rate) => ({ ...rate, applies: rate === appliesOnProject })),
    byTask: groupedBy(
      project.taskRates.map(({ task, ...rate }) => ({ owner: task, rate })),
      today,
    ).map(({ owner, rates }) => ({ task: owner, rates })),
    byPerson: groupedBy(
      project.memberRates.map(({ person, ...rate }) => ({ owner: person, rate })),
      today,
    ).map(({ owner, rates }) => ({ person: owner, rates })),
  };
}

function groupedBy(ratesOf: { owner: Named; rate: Rate }[], today: string) {
  const groups = new Map<string, { owner: Named; rates: Rate[] }>();
  for (const { owner, rate } of ratesOf) {
    const group = groups.get(owner.id) ?? { owner, rates: [] };
    group.rates.push(rate);
    groups.set(owner.id, group);
  }
  return [...groups.values()]
    .toSorted((a, b) => a.owner.name.localeCompare(b.owner.name))
    .map(({ owner, rates }) => {
      const sorted = newestFirst(rates);
      const applying = sorted.find((rate) => rate.startsOn <= today);
      return { owner, rates: sorted.map((rate) => ({ ...rate, applies: rate === applying })) };
    });
}

function newestFirst<T extends Rate>(rates: T[]) {
  return rates.toSorted((a, b) => b.startsOn.localeCompare(a.startsOn));
}
