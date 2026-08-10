# Requirements Document

## Introduction

This document defines the requirements for a Computerized Maintenance Management System (CMMS) website. The system enables maintenance teams to manage assets, schedule and track work orders, control spare parts inventory, and generate maintenance reports. It is built using HTML5, Tailwind CSS, Vanilla JavaScript on the frontend, PHP (Native or Laravel) on the backend, and MySQL/MariaDB as the database. The system targets technicians, operators, supervisors, and administrators working in industrial or facility maintenance environments.

---

## Glossary

- **CMMS**: Computerized Maintenance Management System — the web application described in this document.
- **Asset**: Any physical equipment, machine, or facility component tracked and maintained within the system.
- **Work_Order**: A formal record authorizing and documenting a maintenance task assigned to one or more technicians.
- **PM**: Preventive Maintenance — scheduled maintenance performed at regular intervals to prevent equipment failure.
- **Inventory**: The collection of spare parts, consumables, and materials stored and tracked by the system.
- **User**: Any authenticated person interacting with the CMMS, regardless of role.
- **Technician**: A User role responsible for executing maintenance tasks and updating work order status.
- **Supervisor**: A User role responsible for approving work orders, reviewing reports, and overseeing technicians.
- **Administrator**: A User role with full system access, including user management and system configuration.
- **Dashboard**: The main landing page after login, displaying key metrics, alerts, and summaries.
- **Session**: An authenticated server-side context established after a successful login.
- **RBAC**: Role-Based Access Control — the mechanism restricting system features based on User role.
- **Audit_Log**: A permanent, append-only record of significant user actions and system events.
- **Notification**: An in-app alert delivered to a User about a relevant system event.
- **File**: An uploaded document, image, or PDF associated with an Asset, Work_Order, or maintenance record.
- **API**: Application Programming Interface — the RESTful HTTP interface between frontend and backend.
- **MVC**: Model-View-Controller — the architectural pattern used for backend code organization.
- **CSRF_Token**: A cryptographic token included in state-changing requests to prevent cross-site request forgery.
- **KPI**: Key Performance Indicator — a measurable metric displayed on the Dashboard (e.g., MTTR, MTBF, OEE).
- **MTTR**: Mean Time To Repair — average time to complete a repair work order.
- **MTBF**: Mean Time Between Failures — average time between asset failure events.

---

## Requirements

---

### Requirement 1: User Authentication

**User Story:** As a User, I want to securely log in and out of the CMMS, so that only authorized personnel can access maintenance data.

#### Acceptance Criteria

1. WHEN a User submits valid credentials, THE Authentication_System SHALL establish a server-side Session and redirect the User to the Dashboard.
2. WHEN a User submits invalid credentials, THE Authentication_System SHALL display a descriptive error message and SHALL NOT reveal whether the username or password was incorrect.
3. THE Authentication_System SHALL hash all passwords using bcrypt with a minimum cost factor of 12 before storing them in the database.
4. WHILE a Session is inactive for more than 30 minutes, THE Authentication_System SHALL invalidate the Session and redirect the User to the login page.
5. WHEN a User explicitly logs out, THE Authentication_System SHALL destroy the Session and all associated session data.
6. WHEN a login form is submitted, THE Authentication_System SHALL validate the presence of a valid CSRF_Token before processing credentials.
7. IF a User attempts to access a protected route without an active Session, THEN THE Authentication_System SHALL redirect the User to the login page.

---

### Requirement 2: Role-Based Access Control

**User Story:** As an Administrator, I want to assign roles to users, so that each person can only access the features appropriate to their responsibilities.

#### Acceptance Criteria

1. THE RBAC_System SHALL enforce one of three roles for every User: Technician, Supervisor, or Administrator.
2. WHEN a User requests access to a module, THE RBAC_System SHALL verify the User's role before granting or denying access.
3. IF a User attempts to access a resource outside their role's permissions, THEN THE RBAC_System SHALL return an HTTP 403 response and display an access-denied message.
4. THE Administrator SHALL assign, modify, and revoke User roles through the user management interface.
5. WHEN a User's role is changed, THE RBAC_System SHALL apply the new permissions on the User's next authenticated request.
6. THE RBAC_System SHALL enforce access control on every API endpoint, not only on the frontend navigation.

---

### Requirement 3: Asset Management

**User Story:** As a Supervisor, I want to register and manage assets, so that the team has a complete and accurate inventory of all equipment.

#### Acceptance Criteria

1. THE Asset_Manager SHALL allow an Administrator or Supervisor to create, read, update, and deactivate Asset records.
2. WHEN an Asset is created, THE Asset_Manager SHALL require the following fields: asset name, asset code (unique), category, location, and status.
3. THE Asset_Manager SHALL support attaching Files (images, PDF manuals) to an Asset record.
4. WHEN an Asset code is submitted, THE Asset_Manager SHALL verify uniqueness and, IF a duplicate is detected, THEN THE Asset_Manager SHALL reject the submission with a descriptive error message.
5. THE Asset_Manager SHALL maintain a complete history of all Work_Orders and maintenance events associated with each Asset.
6. WHEN an Asset is deactivated, THE Asset_Manager SHALL retain all historical records associated with that Asset.
7. THE Asset_Manager SHALL support filtering and searching Assets by name, code, category, location, and status.
8. WHEN a search query is submitted, THE Asset_Manager SHALL return matching results within 2 seconds.

---

### Requirement 4: Work Order Management

**User Story:** As a Supervisor, I want to create and assign work orders, so that maintenance tasks are formally tracked from creation to completion.

#### Acceptance Criteria

1. THE Work_Order_Manager SHALL allow Supervisors and Administrators to create Work_Orders with the following required fields: title, associated Asset, priority (Low/Medium/High/Critical), type (Corrective/Preventive/Inspection), assigned Technician, and due date.
2. WHEN a Work_Order is created, THE Work_Order_Manager SHALL set its initial status to "Open".
3. THE Work_Order_Manager SHALL support the following status transitions: Open → In Progress → Pending Parts → Completed → Closed.
4. WHEN a Technician updates a Work_Order status, THE Work_Order_Manager SHALL record the timestamp and the Technician's identity in the Work_Order history.
5. WHEN a Work_Order status changes, THE Notification_System SHALL deliver an in-app Notification to the assigned Technician and the creating Supervisor.
6. THE Work_Order_Manager SHALL allow attaching Files (photos, reports, documents) to a Work_Order.
7. WHEN a Work_Order is marked Completed, THE Work_Order_Manager SHALL require the Technician to enter actual labor hours and a completion note before saving.
8. THE Work_Order_Manager SHALL support filtering Work_Orders by status, priority, type, assigned Technician, Asset, and date range.
9. IF a Work_Order's due date passes while its status is not Completed or Closed, THEN THE Work_Order_Manager SHALL mark the Work_Order as overdue and trigger a Notification to the assigned Supervisor.

---

### Requirement 5: Preventive Maintenance Scheduling

**User Story:** As a Supervisor, I want to define recurring maintenance schedules for assets, so that preventive maintenance tasks are generated automatically.

#### Acceptance Criteria

1. THE PM_Scheduler SHALL allow Supervisors and Administrators to define PM schedules for Assets with the following fields: schedule name, associated Asset, frequency (daily/weekly/monthly/quarterly/annually or custom interval in days), task description, and assigned Technician.
2. WHEN a PM schedule's trigger date is reached, THE PM_Scheduler SHALL automatically generate a Work_Order with status "Open" and type "Preventive".
3. WHEN a PM Work_Order is auto-generated, THE Notification_System SHALL deliver an in-app Notification to the assigned Technician and Supervisor.
4. THE PM_Scheduler SHALL display a calendar view of upcoming PM tasks for the next 30 days.
5. WHEN a PM schedule is deactivated, THE PM_Scheduler SHALL stop generating new Work_Orders but SHALL retain all previously generated Work_Orders.
6. THE PM_Scheduler SHALL allow attaching a checklist of tasks to a PM schedule, and THE Work_Order_Manager SHALL display the checklist on the generated Work_Order.

---

### Requirement 6: Spare Parts and Inventory Management

**User Story:** As a Technician, I want to track spare parts usage and stock levels, so that required parts are available when maintenance tasks are performed.

#### Acceptance Criteria

1. THE Inventory_Manager SHALL allow Administrators and Supervisors to create, read, update, and deactivate spare part records with the following required fields: part name, part number (unique), unit of measure, minimum stock level, and current stock quantity.
2. WHEN a part is used on a Work_Order, THE Inventory_Manager SHALL deduct the consumed quantity from the current stock and record the transaction against the Work_Order.
3. WHEN a part's current stock quantity falls at or below its minimum stock level, THE Inventory_Manager SHALL trigger a low-stock Notification to the Supervisor and Administrator.
4. THE Inventory_Manager SHALL maintain a complete transaction history for each part, including receipts, issues, and adjustments with timestamps and User identity.
5. WHEN a stock adjustment is submitted, THE Inventory_Manager SHALL require a reason code before saving the adjustment.
6. THE Inventory_Manager SHALL support filtering and searching parts by name, part number, and stock status.
7. THE Inventory_Manager SHALL prevent stock quantities from being reduced below zero and, IF such a reduction is attempted, THEN THE Inventory_Manager SHALL reject the transaction with a descriptive error message.

---

### Requirement 7: Dashboard and KPI Reporting

**User Story:** As a Supervisor, I want a real-time dashboard showing key maintenance metrics, so that I can monitor team performance and asset health at a glance.

#### Acceptance Criteria

1. THE Dashboard SHALL display the following KPIs: total open Work_Orders, overdue Work_Orders, Work_Orders completed this month, assets with active PM schedules, and low-stock parts count.
2. WHEN the Dashboard is loaded, THE Dashboard SHALL render all KPI widgets within 3 seconds on a standard broadband connection.
3. THE Dashboard SHALL display a chart of Work_Order completion trends for the past 30 days.
4. THE Dashboard SHALL display a list of the 10 most recently updated Work_Orders with their status and priority.
5. THE Dashboard SHALL display upcoming PM tasks due within the next 7 days.
6. THE Dashboard SHALL support dark mode, applying a dark color scheme to all widgets and charts when dark mode is active.
7. WHEN a KPI widget is clicked, THE Dashboard SHALL navigate the User to the corresponding filtered list view.

---

### Requirement 8: Reporting and Analytics

**User Story:** As a Supervisor, I want to generate maintenance reports, so that I can analyze performance trends and support management decisions.

#### Acceptance Criteria

1. THE Report_Generator SHALL produce the following report types: Work_Order summary, Asset maintenance history, PM compliance rate, Inventory consumption, and Technician performance.
2. WHEN a report is requested, THE Report_Generator SHALL allow the User to filter by date range, Asset, Technician, and Work_Order type before generating.
3. WHEN a report is generated, THE Report_Generator SHALL render the results within 5 seconds for datasets up to 10,000 records.
4. THE Report_Generator SHALL allow exporting any report to PDF format.
5. THE Report_Generator SHALL calculate and display MTTR and MTBF per Asset for the selected date range.

---

### Requirement 9: Notification System

**User Story:** As a Technician, I want to receive in-app notifications about my assigned work orders, so that I am immediately aware of new tasks and status changes.

#### Acceptance Criteria

1. THE Notification_System SHALL deliver in-app Notifications to the relevant User within 60 seconds of the triggering event.
2. THE Notification_System SHALL display an unread Notification count badge on the navigation bar for each User.
3. WHEN a User opens the Notification panel, THE Notification_System SHALL display all unread Notifications with a timestamp and a brief description of the triggering event.
4. WHEN a User clicks a Notification, THE Notification_System SHALL mark it as read and navigate the User to the relevant record.
5. THE Notification_System SHALL retain Notification history for a minimum of 90 days.
6. WHERE email notifications are configured, THE Notification_System SHALL send an email to the User's registered address for critical-priority Work_Order assignments and overdue Work_Order alerts.

---

### Requirement 10: File Management

**User Story:** As a Technician, I want to upload photos and documents to work orders and assets, so that maintenance evidence and manuals are stored alongside the relevant records.

#### Acceptance Criteria

1. THE File_Manager SHALL accept uploads of the following file types: JPEG, PNG, GIF (images), PDF, and DOCX (documents).
2. WHEN a file is uploaded, THE File_Manager SHALL validate the file type by inspecting the MIME type and SHALL reject files with disallowed types with a descriptive error message.
3. THE File_Manager SHALL enforce a maximum file size of 20 MB per upload.
4. WHEN a file exceeds the maximum size, THE File_Manager SHALL reject the upload and display the size limit to the User.
5. THE File_Manager SHALL store uploaded files outside the web root directory to prevent direct URL access.
6. WHEN a User requests a file download, THE File_Manager SHALL verify the User's authorization before serving the file.
7. THE File_Manager SHALL generate a unique, non-guessable filename for each uploaded file to prevent enumeration attacks.

---

### Requirement 11: User Management

**User Story:** As an Administrator, I want to manage user accounts, so that the system always reflects the current workforce and their access levels.

#### Acceptance Criteria

1. THE User_Manager SHALL allow Administrators to create, read, update, and deactivate User accounts.
2. WHEN a new User account is created, THE User_Manager SHALL require: full name, email address (unique), role, and a temporary password.
3. WHEN a User account is deactivated, THE User_Manager SHALL immediately invalidate any active Sessions for that User.
4. THE User_Manager SHALL prevent deletion of User accounts that have associated Work_Orders or Audit_Log entries; deactivation SHALL be used instead.
5. WHEN a User's email address is changed, THE User_Manager SHALL verify the new address is unique before saving.
6. THE User_Manager SHALL allow a User to update their own profile information (name, email, password) without Administrator intervention.
7. WHEN a User changes their own password, THE User_Manager SHALL require the current password for verification before accepting the new password.

---

### Requirement 12: Audit Logging

**User Story:** As an Administrator, I want a complete audit trail of user actions, so that I can investigate incidents and demonstrate compliance.

#### Acceptance Criteria

1. THE Audit_Logger SHALL record an entry for each of the following events: User login, User logout, Work_Order creation/update/closure, Asset creation/update/deactivation, Inventory adjustment, User account creation/modification/deactivation, and role change.
2. WHEN an auditable event occurs, THE Audit_Logger SHALL record: event type, User identity, timestamp (UTC), affected record identifier, and a before/after snapshot of changed fields.
3. THE Audit_Logger SHALL store Audit_Log entries in an append-only manner; no User or role SHALL be permitted to modify or delete Audit_Log entries.
4. THE Administrator SHALL search and filter Audit_Log entries by User, event type, date range, and affected record.
5. WHEN an Audit_Log search is executed, THE Audit_Logger SHALL return results within 3 seconds for datasets up to 100,000 entries.

---

### Requirement 13: Security Controls

**User Story:** As an Administrator, I want the system to enforce security best practices, so that maintenance data is protected from unauthorized access and common web attacks.

#### Acceptance Criteria

1. THE API SHALL include a valid CSRF_Token in all state-changing requests (POST, PUT, PATCH, DELETE) and, IF the token is absent or invalid, THEN THE API SHALL reject the request with an HTTP 403 response.
2. THE Backend SHALL use parameterized queries or a prepared statement interface for all database interactions to prevent SQL injection.
3. THE Frontend SHALL encode all user-supplied content before rendering it in the DOM to prevent XSS attacks.
4. THE Backend SHALL sanitize and validate all input received from the client before processing or persisting it.
5. WHEN a Session is established, THE Authentication_System SHALL set the session cookie with the HttpOnly and Secure flags and a SameSite=Strict attribute.
6. THE System SHALL enforce HTTPS for all communications in production deployments.
7. WHEN five consecutive failed login attempts are detected from the same IP address within 10 minutes, THE Authentication_System SHALL temporarily block further login attempts from that IP for 15 minutes.

---

### Requirement 14: Responsive and Accessible UI

**User Story:** As a Technician, I want to use the CMMS on my mobile device in the field, so that I can update work orders without returning to a desktop workstation.

#### Acceptance Criteria

1. THE UI SHALL render correctly and remain fully functional on viewport widths from 320px (mobile) to 2560px (large desktop).
2. THE UI SHALL apply a mobile-first layout using Tailwind CSS breakpoint utilities, progressively enhancing the layout for larger viewports.
3. THE UI SHALL support dark mode by toggling a CSS class on the root element, applying a dark color scheme to all pages and components.
4. WHEN a User toggles dark mode, THE UI SHALL persist the preference in the browser's local storage and apply it on subsequent page loads.
5. THE UI SHALL render correctly on the current stable versions of Google Chrome, Microsoft Edge, Mozilla Firefox, and Safari.
6. THE UI SHALL provide sufficient color contrast with a minimum contrast ratio of 4.5:1 for normal text and 3:1 for large text, in compliance with WCAG 2.1 AA.
7. THE UI SHALL support keyboard navigation for all interactive elements, including forms, buttons, modals, and navigation menus.
8. WHEN a form is submitted with invalid data, THE UI SHALL display inline validation error messages adjacent to the relevant fields without a full page reload.

---

### Requirement 15: Performance and Scalability

**User Story:** As a Supervisor, I want the system to remain fast as the volume of assets and work orders grows, so that the team is not slowed down by system latency.

#### Acceptance Criteria

1. THE Dashboard SHALL complete its initial load within 3 seconds on a standard broadband connection (≥10 Mbps) for datasets up to 50,000 Work_Orders.
2. THE Backend SHALL apply database indexes on all foreign key columns and on columns used in frequent filter and search queries.
3. THE UI SHALL implement lazy loading for table rows and images when a list contains more than 50 records.
4. THE Backend SHALL paginate all list API responses, returning a maximum of 50 records per page by default.
5. THE System SHALL support a minimum of 100 concurrent authenticated Users without degradation of response times beyond the stated limits.
6. THE Database_Schema SHALL use foreign key constraints to enforce referential integrity between related tables.
7. THE System architecture SHALL allow future addition of multi-site support, IoT sensor integration, SCADA integration, and predictive maintenance modules without requiring a full rewrite of the core codebase.

---

### Requirement 16: Data Integrity

**User Story:** As an Administrator, I want the system to prevent duplicate and inconsistent records, so that maintenance data remains trustworthy.

#### Acceptance Criteria

1. THE Database_Schema SHALL enforce unique constraints on Asset codes, part numbers, and User email addresses at the database level.
2. WHEN a Work_Order is closed, THE Work_Order_Manager SHALL verify that all associated Inventory transactions have been finalized before allowing the status change.
3. THE Inventory_Manager SHALL use database transactions to ensure that stock deductions and Work_Order part-usage records are committed atomically; IF either operation fails, THEN THE Inventory_Manager SHALL roll back both operations.
4. THE System SHALL prevent a User from submitting the same form twice by disabling the submit button after the first click until a server response is received.
5. THE Audit_Logger SHALL record a data integrity violation event WHEN a duplicate record insertion is attempted and rejected by the database.

---

### Requirement 17: Backup and Availability

**User Story:** As an Administrator, I want the system to support database backups, so that maintenance data can be recovered after a failure.

#### Acceptance Criteria

1. THE System SHALL be deployable on Apache or Nginx web servers on shared hosting or VPS environments.
2. THE System SHALL provide a documented procedure for performing a full MySQL/MariaDB database backup.
3. THE System SHALL log all unhandled application errors to a server-side log file with a timestamp, error message, and stack trace.
4. WHEN an unhandled error occurs during an API request, THE Backend SHALL return a generic error message to the client and SHALL NOT expose stack traces or internal system details in the response.
5. THE System SHALL target 99% uptime, and THE Backend SHALL implement error handling on all database operations to prevent unhandled exceptions from crashing the application.

---

### Requirement 18: Version Control and Code Standards

**User Story:** As a Developer, I want the codebase to follow consistent standards and be tracked in version control, so that the project is maintainable and collaborative.

#### Acceptance Criteria

1. THE Codebase SHALL be tracked in a Git repository hosted on GitHub.
2. THE Backend SHALL follow the MVC pattern, separating Models, Views (or API response formatters), and Controllers into distinct directories.
3. THE Frontend JavaScript SHALL be organized into reusable modules, with no business logic embedded in HTML files.
4. THE Codebase SHALL use Tailwind CSS utility classes for all styling; inline CSS SHALL only be used when a utility class equivalent does not exist.
5. THE Codebase SHALL include a README file documenting: project setup instructions, environment variable configuration, database migration steps, and deployment procedure.
```
