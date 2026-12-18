import { Activity, Bell, CheckCircle, Clock, Inbox, Radio } from "lucide-react"
import { useState } from "react"
import { ActivityHistogram } from "@/components/ui/activity-histogram"
import { Button } from "@/components/ui/button"
import { DashboardEvent, DashboardRecord, DashboardRecords } from "@/components/ui/dashboard-feed"
import { DashboardHeader, DashboardTitle } from "@/components/ui/dashboard-header"
import { ItemGroup } from "@/components/ui/item"
import { Text } from "@/components/ui/text"
import { Timeline, TimelineGroup } from "@/components/ui/timeline"

export function DashboardParts() {
  const [page, setPage] = useState("Today")
  const [message, setMessage] = useState("Ready")
  const [paused, setPaused] = useState(false)
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <DashboardHeader
        identity={<>Reports</>}
        label="Reports"
        current={page}
        destinations={[
          { id: "Today", label: "Today", icon: <Activity size={16} /> },
          { id: "History", label: "History", icon: <Clock size={16} />, count: 2 },
          { id: "Inbox", label: "Inbox", icon: <Inbox size={16} />, disabled: true },
        ]}
        onNavigate={setPage}
      />
      <DashboardTitle>{page}</DashboardTitle>
      <ActivityHistogram
        label="Changes by hour"
        summary={page === "Today" ? "15 changes" : "No changes"}
        bins={[0, 2, 0, 3, 1, 6, 2, 1].map((value, i) => ({ label: `${9 + i}h`, value: page === "Today" ? value : 0 }))}
        actions={
          <Button variant="ghost" onClick={() => setMessage("Refreshed")}>
            Refresh
          </Button>
        }
      />
      <ItemGroup>
        <DashboardRecord
          compact
          title="Subscription expired"
          icon={<Bell size={16} />}
          description="Review delivery options"
          status="Expired"
          statusTone="warning"
          onOpen={() => setMessage("Delivery options")}
        />
      </ItemGroup>
      <DashboardRecords>
        <DashboardRecord
          title="Daily report"
          description="Collecting changes since midnight."
          status={paused ? "Paused" : "Active"}
          statusTone={paused ? "neutral" : "success"}
          icon={<Radio size={20} />}
          tone="success"
          onOpen={() => setMessage("Daily report")}
          meta="Every weekday"
          actions={
            <Button variant="outline" onClick={() => setPaused(!paused)}>
              {paused ? "Resume" : "Pause"}
            </Button>
          }
        />
      </DashboardRecords>
      <Timeline>
        <TimelineGroup>
          <DashboardEvent
            icon={<CheckCircle size={14} />}
            source="Archive"
            channel="Reports"
            time="5m ago"
            onOpen={() => setMessage("Report sent")}
          >
            Summary delivered
          </DashboardEvent>
          <DashboardEvent
            disabled
            icon={<Clock size={14} />}
            tone="warning"
            source="Schedule"
            onOpen={() => setMessage("Next week")}
          >
            Next report scheduled
          </DashboardEvent>
        </TimelineGroup>
      </Timeline>
      <Text role="status">{message}</Text>
    </div>
  )
}
