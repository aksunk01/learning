# DueBoard — Contextual Action Wheel

Replace the existing page-specific action buttons in DueBoard with a centralized, persistent, customizable radial action wheel inspired by Logitech's Actions Ring in Logi Options+.

The goal is to reduce visual clutter, improve accessibility to frequently used actions, maintain a consistent interaction experience across all pages, and allow users to develop muscle memory through customizable action positions and keyboard shortcuts.

## 1. Codebase analysis

Before implementing anything:

- Inspect the existing frontend architecture, shared application layout, navigation sidebar, theme system, and user preferences implementation.
- Identify all existing page-specific action buttons and their associated functionality.
- Identify existing global actions and keyboard shortcuts.
- Determine which existing components, hooks, utilities, and event handlers can be reused.
- Follow the existing project conventions and instructions defined in CLAUDE.md.

Do not recreate functionality that already exists.

## 2. Placement and persistence

- Integrate a dedicated action wheel trigger into the existing left navigation sidebar.
- Position the trigger between the main navigation items and account-related controls.
- Use subtle visual separation to distinguish the trigger from traditional navigation buttons.
- Keep the trigger in a consistent, predictable location across all pages.
- Support both collapsed and expanded sidebar states.
- Mount the action wheel within the shared application layout rather than separately on each page.
- Use a recognizable icon that communicates quick actions rather than a plus icon that implies creation.
- Remove existing top-right page-specific action buttons after their functionality has been successfully migrated.
- Do not modify unrelated navigation items or dashboard layouts.

## 3. Visual design

Use Logitech's Actions Ring as the primary visual and interaction reference while maintaining DueBoard's existing visual identity.

- Display actions in a circular radial menu with evenly distributed, individually selectable wedge-shaped segments.
- Each segment should contain an icon, a corresponding keyboard number, and an optional descriptive label.
- Include a central circle that displays the currently highlighted action or a default Actions label.
- Allow the central circle to dismiss the wheel when clicked.
- Clearly highlight individual segments when hovered over, focused, or selected.
- Use subtle borders, rounded geometry, and contrasting surfaces to visually distinguish segments.
- Implement smooth, lightweight expansion and collapse animations.
- Maintain consistent icon sizing, typography, spacing, and visual hierarchy.
- Reuse existing theme variables and support both light and dark themes.
- Avoid excessive gradients, shadows, colors, or decorative effects.
- Render the wheel as an overlay without shifting surrounding page content.
- Open the wheel to the right of the sidebar trigger, positioning it so that the entire wheel remains within the viewport.
- Ensure the wheel appears above surrounding dashboard content and is not clipped by parent containers.

The wheel should feel like a native part of DueBoard rather than an unrelated third-party component.

## 4. Mouse and touch interaction

The action wheel should support the following interaction behavior:

- Hovering over the sidebar trigger opens the wheel by default.
- Keep the wheel open while the cursor moves between the trigger and the wheel.
- Prevent accidental dismissal when crossing the space between the trigger and the wheel.
- Highlight the corresponding segment when the cursor moves over it.
- Display the highlighted action's name in the center of the wheel.
- Clicking a segment executes its corresponding action.
- Automatically dismiss the wheel after an action is executed.
- Collapse the wheel when the cursor leaves the interaction area after a short delay.
- Allow users to open or close the wheel by clicking the trigger.
- Dismiss the wheel when the user clicks outside it.
- Support touchscreen devices through tap-based activation.
- Do not execute actions merely because the user hovers over a segment.

## 5. Contextual and global actions

The action wheel must support two categories of actions.

### Contextual actions

Contextual actions depend on the current page and should reuse existing page functionality.

For example:

- Dashboard: create an assignment, view tasks.
- Courses: add a course, edit a course.
- Calendar: create an event, navigate to today.
- Documents: upload a document, create a folder.

These are illustrative examples. Determine the actual available actions by inspecting the codebase. Do not implement unrelated features simply because they are listed here.

### Global actions

Global actions are available regardless of the current page.

Identify appropriate existing functionality that can be exposed globally.

The action wheel should automatically update its available contextual actions when the user navigates between pages without changing the location of the sidebar trigger.

Use stable action identifiers rather than relying on display labels or array positions.

Each action should support the necessary properties, including:

- Unique identifier.
- Display label.
- Icon.
- Existing execution callback.
- Global or contextual scope.
- Default slot assignment.
- Visibility.
- Disabled state.

Preserve existing permissions, validation, conditional rendering, and business logic.

## 6. Keyboard shortcuts

The action wheel must be fully operable without a mouse.

### Activation shortcut

- Implement an application-wide keyboard shortcut that opens or closes the action wheel.
- Select a sensible default shortcut that minimizes conflicts with browser, operating system, and existing application shortcuts.
- Allow users to customize the activation shortcut.
- Display the configured shortcut in the sidebar trigger's tooltip.
- Open the wheel in the same predictable location regardless of whether it was activated through the keyboard or mouse.
- When opened using the keyboard, keep the wheel open until an action is selected or the user dismisses it. Do not close it simply because the mouse is outside the wheel.

### Number-based action execution

- Assign each wheel segment a corresponding number key from 1 through 8.
- Display the corresponding number within each segment.
- While the wheel is open, pressing a number immediately executes the action assigned to that segment.
- Support both the standard number row and numeric keypad.
- Automatically dismiss the wheel after successful action selection.
- Pressing Escape dismisses the wheel without executing an action.
- Pressing the activation shortcut again closes the wheel.
- Support keyboard focus navigation and Enter-based action selection.
- Empty, unavailable, or disabled segments must not execute actions.

The intended interaction is:

1. Press the configured activation shortcut.
2. Press the number corresponding to the desired action.
3. Execute the action and dismiss the wheel.

### Keyboard safety

- Number keys must behave normally when the wheel is closed.
- Prevent shortcuts from interfering with text inputs, textareas, content-editable elements, or active modal dialogs.
- Prevent repeated action execution when a key is held down.
- Avoid conflicts with existing application shortcuts.
- Properly register and clean up keyboard event listeners.
- Do not unnecessarily intercept browser keyboard events.
- Ensure mouse and keyboard interactions use the same underlying action handlers.
- Restore focus appropriately when the wheel is dismissed.

## 7. User customization

Add an Action Wheel section to the existing user preferences interface.

Use Logitech's Actions Ring customization interface as inspiration.

### Interactive configuration interface

Display an interactive preview of the radial wheel that allows users to:

- Select the page whose wheel configuration they want to customize.
- Click individual wheel segments to configure their assigned actions.
- Select from a list of available global and contextual actions.
- Reassign actions to different segments.
- Remove actions from segments.
- Reorder actions.
- Preview configuration changes before leaving the settings interface.

Reuse existing selection and drag-and-drop components if available. Do not introduce a new dependency solely for reordering actions.

### Wheel preferences

Allow users to configure:

- Number of segments: 4, 6, or 8.
- Activation behavior: hover or click.
- Custom keyboard activation shortcut.
- Whether action text labels are displayed.
- Whether keyboard number indicators are displayed.
- Whether expansion and collapse animations are enabled.

### Global action assignments

Allow users to reserve specific wheel segments for global actions.

Global actions should retain their assigned positions across all pages, helping users develop consistent muscle memory.

### Page-specific assignments

Allow users to independently customize contextual actions for each supported page.

For example, a user may configure:

Dashboard:
- Slot 1: Add assignment.
- Slot 2: View tasks.

Courses:
- Slot 1: Add course.
- Slot 2: Edit course.

Global:
- Slot 7: Search.
- Slot 8: Settings.

These examples demonstrate the configuration model and should not be treated as requirements to implement new functionality.

### Configuration rules

- Global assignments should retain their positions across page configurations.
- Prevent conflicting global and contextual slot assignments.
- Do not automatically shift action positions when an action becomes temporarily unavailable.
- Keep empty segments visually distinguishable from assigned segments.
- Prevent duplicate assignments within the same wheel configuration.
- Ensure users can still access available actions that have not been assigned to a wheel segment through a simple overflow mechanism.
- Provide the ability to reset an individual page configuration.
- Provide the ability to reset global assignments.
- Provide the ability to restore all action wheel preferences to their defaults.
- Handle segment count changes without silently discarding existing assignments.

## 8. Preference persistence

Use the application's existing user preference storage mechanism.

Persist the following:

- Global action assignments.
- Page-specific action assignments.
- Segment count.
- Activation behavior.
- Keyboard activation shortcut.
- Label visibility.
- Number indicator visibility.
- Animation preferences.

Preferences must survive page navigation, refreshes, and subsequent login sessions according to the application's existing preference persistence behavior.

Provide sensible defaults for users who have not customized their wheel.

Handle missing, invalid, or outdated preferences gracefully. If an action is removed from the application, its saved assignment must not cause the wheel to crash.

Avoid introducing a separate preference management system.

## 9. Responsive behavior and accessibility

- Support desktop, tablet, and mobile layouts.
- Support collapsed and expanded navigation sidebar states.
- Automatically adjust the wheel's positioning to prevent viewport clipping.
- Provide a touch-friendly interaction mechanism on devices without hover support.
- Adapt the wheel size to smaller screens.
- Ensure action segments have sufficiently large interaction targets.
- Provide descriptive accessible labels for all actions.
- Support visible keyboard focus indicators.
- Respect reduced-motion accessibility preferences.
- Maintain sufficient contrast in both light and dark themes.
- Ensure the action wheel is usable without relying exclusively on color, hover, or animation.

## 10. Architecture and implementation

Create a single reusable action wheel system integrated into the shared application layout.

The architecture should allow individual pages to expose their existing actions to the persistent action wheel without duplicating functionality.

- Reuse existing application state management where appropriate.
- Reuse existing action callbacks and business logic.
- Reuse existing icons, tooltips, dialogs, overlays, and styling utilities.
- Consider SVG for rendering the radial geometry while preserving accessible interactive controls.
- Avoid unnecessary third-party radial menu libraries.
- Avoid introducing new dependencies unless absolutely necessary.
- Avoid unnecessary global state or complex abstraction layers.
- Keep action definitions, rendering, execution, and user configuration logically separated without overengineering.
- Do not duplicate existing frontend or backend functionality.
- Do not modify unrelated portions of the application.
- Do not introduce backend changes unless required by the existing preference persistence architecture.

Prioritize the simplest implementation that satisfies the requirements.

## 11. Migration

Migrate existing page-specific actions incrementally.

- Identify the existing action buttons on each page.
- Connect their existing handlers to the action wheel.
- Verify that each migrated action behaves identically to its original implementation.
- Preserve existing dialogs, forms, validation, permissions, and notifications.
- Remove the original top-right buttons only after confirming their functionality is accessible through the wheel.
- Ensure no existing functionality becomes inaccessible.

## 12. Testing and validation

Validate the following scenarios:

- Opening and closing the wheel using hover.
- Opening and closing the wheel using click.
- Opening and closing the wheel using the configured keyboard shortcut.
- Executing actions through mouse clicks.
- Executing actions through number keys.
- Dismissing the wheel using Escape.
- Navigating between pages and receiving the correct contextual actions.
- Maintaining consistent global action positions across pages.
- Customizing and reordering wheel segments.
- Persisting preferences after refreshing the application.
- Handling empty and disabled segments.
- Handling actions that are no longer available.
- Changing the number of wheel segments.
- Accessing unassigned actions.
- Preventing shortcuts from interfering with normal typing.
- Preventing duplicate action execution.
- Supporting light and dark themes.
- Supporting collapsed and expanded sidebar states.
- Supporting mobile and touchscreen devices.
- Preventing viewport clipping and unintended layout shifts.
- Verifying that all migrated actions retain their original functionality.

Use the existing testing infrastructure and run relevant linting, type checking, and build validation.

## 13. Expected final result

The completed feature should provide a persistent, customizable action wheel that serves as DueBoard's centralized quick-action system.

The user should be able to:

- Access contextual actions from the same location on every page.
- Hover over a single sidebar button to reveal a Logitech-inspired radial menu.
- Open the wheel using a customizable keyboard shortcut.
- Execute actions immediately by pressing their assigned number keys.
- Customize the wheel independently
