import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { BlockGroup } from '../stats/blocks'
import { effortWord } from '../stats/progress'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'

/** How many blocks the comparison lists (the newest). */
const ROWS = 5

/** The newest blocks side by side: workouts done of planned, average effort and median minutes. */
export const BlockCompare = ({ blocks }: { blocks: BlockGroup[] }): JSX.Element | null => {
  const [all, setAll] = useState(false)
  if (blocks.length < 2) return null
  const rows = all ? blocks : blocks.slice(0, ROWS)
  const cell = 'py-2 pr-2 text-left align-top text-sm text-text-secondary'
  const head = 'pb-1 pr-2 text-left align-bottom text-caption font-medium text-text-muted'
  return (
    <Card class="p-4">
      <table class="w-full table-fixed border-collapse" data-testid="block-compare">
        <caption class="pb-2 text-left text-row-title text-text-primary">Compare blocks</caption>
        <thead>
          <tr>
            <th scope="col" class={`${head} w-[28%]`}>
              Block
            </th>
            <th scope="col" class={head}>
              Done
            </th>
            <th scope="col" class={head}>
              Effort
            </th>
            <th scope="col" class={`${head} pr-0`}>
              Minutes
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          {rows.map((b) => (
            <tr key={b.key}>
              <th scope="row" class={`${cell} font-medium text-text-primary`}>
                <span class="break-words">{b.label}</span>
              </th>
              <td class={cell}>
                {b.done} of {b.planned}
                {(b.derived || !b.plannedKnown) && <span class="sr-only"> (estimated plan)</span>}
              </td>
              <td class={cell}>
                {b.effortAvg === null ? (
                  <>
                    <span aria-hidden="true">–</span>
                    <span class="sr-only">no effort rated</span>
                  </>
                ) : (
                  `${effortWord(Math.round(b.effortAvg))} ${b.effortAvg.toFixed(1)}`
                )}
              </td>
              <td class={`${cell} pr-0`}>
                {b.medianMinutes === null ? (
                  <>
                    <span aria-hidden="true">–</span>
                    <span class="sr-only">no length</span>
                  </>
                ) : (
                  b.medianMinutes
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {blocks.length > ROWS && (
        <Button variant="ghost" full class="mt-2" onClick={() => setAll(!all)}>
          {all ? `Show the last ${ROWS} blocks` : `All blocks (${blocks.length})`}
        </Button>
      )}
    </Card>
  )
}
