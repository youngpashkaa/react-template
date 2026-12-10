import { create } from 'zustand'

interface DeviceStore {
  isMobile: boolean
}

const readDesktopBreakpoint = () => {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-desktop').trim()
  if (!value) {
    throw new Error('--breakpoint-desktop is not defined: keep it in the `@theme static` block of src/index.css')
  }
  return value
}

export const useDeviceStore = create<DeviceStore>((set) => {
  const desktop = window.matchMedia(`(min-width: ${readDesktopBreakpoint()})`)

  desktop.addEventListener('change', (event) => set({ isMobile: !event.matches }))

  return { isMobile: !desktop.matches }
})
