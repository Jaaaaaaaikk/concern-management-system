export function useDesktopSidebar() {
  const isCollapsed = useState('desktop-sidebar-collapsed', () => false)
  return { isCollapsed }
}
