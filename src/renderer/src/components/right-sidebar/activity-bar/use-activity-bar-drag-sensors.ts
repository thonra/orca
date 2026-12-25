import { useSensor, useSensors, type SensorDescriptor, type SensorOptions } from '@dnd-kit/core'
import type { ActivityBarPosition } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { TabDragPointerSensor } from '../../tab-group/drag/tab-drag-pointer-sensor'

// Only movement along the strip drags, so a press that slips off-axis still selects its tab (#148).
const POINTER_SENSOR_OPTIONS = {
  side: { activationConstraint: { distance: { y: 5 } } },
  top: { activationConstraint: { distance: { x: 5 } } }
}

export function useActivityBarDragSensors(
  position: ActivityBarPosition
): SensorDescriptor<SensorOptions>[] {
  // PointerSensor takes macOS full screen's one stray move after a press for a drag and eats the click (#49455).
  return useSensors(useSensor(TabDragPointerSensor, POINTER_SENSOR_OPTIONS[position]))
}
