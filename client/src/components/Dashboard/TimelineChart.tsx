import type { StatsGroupBy, StatsOverview } from '../../types/stats'
import { GROUP_BY_LABEL } from '../charts/bucketLabels'
import { ChartPanel, RevenueProfitChart } from '../charts/MetricCharts'
import { Reveal } from './animation'
import type { GroupByChoice } from './dateRange'
import { GroupBySelect } from './GroupBySelect'

export function TimelineChart({
  data,
  groupByChoice,
  suggested,
  isDisabled,
  onGroupByChange,
}: {
  data: StatsOverview
  groupByChoice: GroupByChoice
  suggested: StatsGroupBy
  isDisabled: (groupBy: StatsGroupBy) => boolean
  onGroupByChange: (value: GroupByChoice) => void
}) {
  const { groupBy } = data.range

  return (
    <Reveal>
      <ChartPanel
        title={`Doanh thu và lợi nhuận theo ${GROUP_BY_LABEL[groupBy]}`}
        action={
          <GroupBySelect
            value={groupByChoice}
            suggested={suggested}
            isDisabled={isDisabled}
            onChange={onGroupByChange}
          />
        }
      >
        <RevenueProfitChart data={data.timeline} groupBy={groupBy} />
      </ChartPanel>
    </Reveal>
  )
}
