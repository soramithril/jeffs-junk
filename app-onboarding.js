// ═══════════════════════════════════════
//  ONBOARDING — visual manual + spotlight walkthroughs (v=292)
// ═══════════════════════════════════════
// One engine. Every page is a spotlight SEQUENCE of steps; each step rings a real
// element and explains it. The manual lists every page; clicking one plays that
// page's sequence. "Take the full tour" chains them all in sidebar order. Search
// jumps straight to the matching element. Admin pages (section 'Admin') only appear
// for users who pass canAccessAnalytics(). Depends on go(), canAccessAnalytics(),
// openM()/closeM() from app.js.

function _helpEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// In sidebar order, grouped by the sidebar's own headings (refreshed 2026-11-26: Dispatch,
// Live Jobs and Bin Pricing rewritten for their redesigns, every other step checked against
// the code, and tours added for every page that had none). restricted:true = admin pages,
// restricted:'owner' = owner pages; view 'jwg:<tab>' opens a Jeff White Group page.
var PAGE_TOURS = [
  // ── Daily ──
  { view:'dashboard', label:'Dashboard', icon:'📊', section:'Daily', summary:'Your daily command center.', steps:[
    { sel:'#global-search-input', title:'Find their booking', body:'Customer on the phone? Type their name, phone number or address here to jump straight to their booking or client record.' },
    { sel:'#card-binavail', title:'Bins available now', body:"How many bins of each size are in the yard right now, with a Fleet deployed bar above. A size turns amber when it's low and shows 'all out' when none are left." },
    { sel:'#card-fleetcrew', title:'Trucks & crew today', body:"One line: how many trucks are ready, any truck that's in the shop named, then the crew carrying jobs today. Click ▾ expand to see every vehicle and crew member." },
    { sel:'.djj-jumpbar', title:'Jump-to bar', body:"Buttons that scroll you to Today's jobs, Needs you, Waiting on call, Bins out or Entered, each with a live count." },
    { sel:'#card-today-jobs', title:"Today's Jobs card", body:'Every job for the chosen day, grouped by type. Use the arrows to change the day; each row has buttons to Assign a bin, Confirm, Pick up, Email or print.' },
    { sel:'#card-will-call', title:'Waiting on Customer Call', body:'Bin rentals with no set pickup date. The customer (usually a contractor) calls when the bin is ready, then you book the pickup.' },
    { sel:'#sec-binsout', title:'Bins Currently Out', body:'Every bin out in the field, grouped by size, with days out. Bins overdue or out 7+ days are flagged as needing attention.' },
    { sel:'#sec-bookings', title:'Entered Today', body:'Jobs typed into the system on this date, whatever day they run, with a reminder of any confirmation emails still to send.' }
  ]},
  { view:'clients', label:'Clients', icon:'👥', section:'Daily', summary:'Your searchable address book of every customer.', steps:[
    { sel:'#view-clients button.btn-primary[onclick="openAddClient()"]', title:'Add Client button', body:'Opens a form to create a brand-new client record with their name, phone, address and other details. Use this for any customer not in the system yet.' },
    { sel:'#atabs-csort', title:'Sort', body:'Reorders the list by A–Z, Most Jobs, or Recent — handy for surfacing your busiest accounts or the newest bookings.' },
    { sel:'#atabs-cshow', title:'Show', body:'Filters who appears: Active customers, ⭐ Top clients (2+ jobs in the last 6 months), 🏗️ Contractors (repeat trade accounts), 😴 Dormant (no jobs in 6+ months), or 🚫 Blacklisted. Blacklisted customers also show up under Active customers, in red, so nobody looks for one and thinks we have never heard of them.' },
    { sel:'[data-tour="clients-range-filter"]', title:'Filter by Job Count', body:'Click to expand min/max filters for bin rentals, junk removals, furniture jobs and total jobs, so you can find, say, every client who has booked 5+ bin rentals.' },
    { sel:'#clients-list', title:'Client list', body:'The main list of client cards — each shows contact info and a job breakdown by type (🚛 bin · 🧹 junk · 🛋️ furniture), with a 🏗️ contractor badge for trade accounts. Click a card for the full profile, or ✏ Edit to update.' }
  ]},
  { view:'jobs', label:'All Jobs', icon:'📋', section:'Daily', summary:'The master list of every service order.', steps:[
    { sel:'[data-tour="jobs-email-presets"]', title:'Email Templates button', body:'Opens the Email Templates page, where the saved confirmation and reminder emails are kept and edited.' },
    { sel:'#jobs-show-seg', title:'Show', body:'Switch the list between Active jobs, Completed (extra jobs), Cancelled (restorable), Postponed, Bins out (every bin deployed) and Recurring (repeat-swap runs).' },
    { sel:'#jobs-filters-btn', title:'Filters', body:'Opens more filters: Service, Date, Bin Drop (not dropped / dropped / picked up) and Live Loads. Anything you pick shows as a removable chip below.' },
    { sel:'#jsort-toggle', title:'Sort toggle', body:'One click flips the list between sorting By Date and Recently Added, so you can see either the schedule order or the newest bookings first.' },
    { sel:'#jobs-cat-view', title:'Service sections', body:'Each service has its own collapsible table with a count of the jobs that match — Bin Rentals, Junk Removal, Quotes, Furniture and Extra Jobs. Click any row to open the full job.' }
  ]},
  { view:'bininventory', label:'Bin Fleet', icon:'🗑️', section:'Daily', summary:'The master list of every rental bin you own.', steps:[
    { sel:'[data-tour="bininventory-addbin"]', title:'Add Bin button', body:'Opens a form to register a brand-new bin into the fleet — set its number, size, colour and type. Use this whenever Jeff buys or builds another bin.' },
    { sel:'#fleet-summary', title:'Fleet summary', body:'Two progress bars — Fleet deployed (how many bins are out) and All-green conversion — plus three clickable tiles flagging bins that need decals, need repaint, or have sat idle 90+ days. A fast health check.' },
    { sel:'#fleet-chips', title:'Filter chips', body:'Filter by status (In yard, Out, Damaged / out of rotation, Being prepped / painted, Not for rent), colour or size. Click the active chip again to clear it.' },
    { sel:'#fleet-sorts', title:'Sort', body:'Reorder by Bin number, Size, or Status — click once to sort, again to flip direction.' },
    { sel:'#fleet-cards', title:'Bin roster', body:'Each bin is a card grouped by size, with an In yard / Out on job toggle, idle days or location, and notes. 🕘 History shows its past; ⋯ More has Book, Report a problem, and Edit/Delete for admins. Switch Cards/Table above.' },
    { sel:'.timeline-wrap', title:'Availability Forecast', body:'Shows how many of each size are free today. Click the header to open a 14-day grid of free bins per size, with Week back / Week ahead to move along.' }
  ]},
  { view:'binmap', label:'Bin Map', icon:'🗺️', section:'Daily', summary:'A live map of every bin out on a rental.', steps:[
    { sel:'#map-container', title:'Bin Map', body:'A live map of every bin currently out on a rental — each pin is a bin at a customer site. Click a pin (or a row in the side list) to see who has it, the size, and when it is due for pickup. Only bins out on active rentals show here, not your whole fleet.' }
  ]},
  { view:'jwg:schedule', label:'Schedule', icon:'🗓️', section:'Daily', summary:"Who works when — the whole team's shifts, day by day.", steps:[
    { sel:'#view-jwgscheduler .sc-week', title:'Pick the week', body:'The arrows step back or forward one week, and the middle shows which week and its dates. When you move off the current week, a This week button brings you back.' },
    { sel:'#view-jwgscheduler .sc-days', title:'Days shown', body:'Green days show on the grid. Tap a day to hide or show it, for example to bring Sunday in.' },
    { sel:'#gw', title:'The week grid', body:"One row per person, grouped by crew, one column per day. Coloured blocks are jobs with their hours, grey striped ones are time away, and blue 🚚 chips are Jeff's Junk bookings on days not filled in yet." },
    { sel:'#day-panel', title:'Set a day', body:'Click any day on the grid and this panel opens for that person. Pick the job, the hours, or time away (day off, sick, no work), and add a note if needed.' },
    { sel:'#view-jwgscheduler button[onclick="JWG.openUsualWeeks()"]', title:'Same every week', body:'Save the usual week for anyone who works the same days every week. When their week is empty, a bar above the grid offers Fill in this week.' },
    { sel:'#view-jwgscheduler .sc-more', title:'More tools', body:"Assign shifts to several people at once, clear shifts, edit the job types and time-away kinds, or change the day's hours." },
    { sel:'#view-jwgscheduler .jwg-tabgroup[data-group="sched"]', title:'Insights tab', body:'Switch to Insights for hours and coverage over a period: total hours, sick days, days off and no-work days, for everyone or one person.' }
  ]},
  { view:'landscaping', label:'Extra Jobs', icon:'🌿', section:'Daily', summary:'Possible, scheduled and finished extra jobs in one place.', steps:[
    { sel:'#view-landscaping .page-header .btn-primary', title:'New Job button', body:'Opens the New Job form already set to Extra Jobs. Tick "No date yet" when the customer just wants it done whenever the crew is free.' },
    { sel:'#ls-tabs', title:'Status tabs', body:'Possible is jobs with no date yet, Scheduled has a date, and Completed is done. Our Shop shows work for our own shop, which also appears under Possible or Scheduled.' },
    { sel:'#view-landscaping [id$="-body"]:not([style*="display: none"]):not([style*="display:none"])', title:'Job cards', body:'Each card shows the customer, phone, address with directions, the quote and the work. On Possible the oldest is at the top, and its "Asked…" tag turns orange after 3 weeks and red after 6. The buttons print the work order or the crew sheet, set the date, or mark it completed.' }
  ]},
  { view:'jwg:summer', label:'Lawn & Grounds', icon:'🌱', section:'Daily', restricted:true, summary:'Summer lawn & grounds sites and their cut days.', steps:[
    { sel:'#view-jwgscheduler .sum-view-switch', title:'Locations or Cut Times', body:'Lawn & grounds locations lists every summer site. Cut Times shows how long the truck spends at each cutting location.' },
    { sel:'#view-jwgscheduler button[onclick="JWG.openAddSummerLocation()"]', title:'Add location', body:'Add a new summer site with its client, address, city, service day and the services we do there, each with how often.' },
    { sel:'#view-jwgscheduler button[onclick^="JWG.SUM.filtersOpen"]', title:'Filters', body:'Opens a search box and drop-downs to sort the sites and narrow them to one service or one day.' },
    { sel:'#view-jwgscheduler button[onclick="JWG.openManageSummerServiceTypes()"]', title:'Edit service list', body:'Add or remove the kinds of summer work you can tick on a site.' },
    { sel:'#view-jwgscheduler .sum-cal-wrap', title:'Weekly schedule', body:'Every site sorted into its service day, Monday to Saturday, with a count per day. Click a site to edit it.' },
    { sel:'#view-jwgscheduler .sum-table', title:'Site list', body:'All sites with their day, address, city, services and notes. Use Edit to change a site or Delete to remove it.' }
  ]},
  { view:'jwg:winter', label:'Snow & Ice', icon:'❄️', section:'Daily', restricted:true, summary:'Winter sites, salt, site plans and contracts.', steps:[
    { sel:'#sx-tabs', title:'Four tabs', body:"Sites is for looking a site up, and Site plans for finishing each site's photo and marks. Snow night runs a storm on the map in driving order, and Snow times shows what each machine did on past snow days." },
    { sel:'#view-jwgscheduler .sx-acts', title:'Page buttons', body:'+ Add site adds a new winter site, and Service list edits the kinds of winter work. Print book makes the printed winter binder, one page per site in route order.' },
    { sel:'#sx-q', title:'Find a site', body:'Type part of an address or nickname to narrow the list.' },
    { sel:'#sx-areas', title:'Area chips', body:'Show one route area or All. When something needs fixing, orange chips appear under these: Contract pending, No photo, No marks, Salt low or Marks to check.' },
    { sel:'#sx-stops', title:'Site list', body:'Sites grouped by area in driving order, with any not on the map yet at the top. A tag on a row flags what is missing; click a site to open it.' },
    { sel:'#sx-detail', title:'The picked site', body:"Shows the site's aerial photo, its setup checklist with the next step to do, and its contract (Pending or Confirmed). You can also turn the services done there on or off and count salt bags with the − and + buttons." }
  ]},

  // ── Quote a job ──
  { view:'pricing', label:'Bin Pricing', icon:'💲', section:'Quote a job', summary:'Quote a bin rental over the phone.', steps:[
    { sel:'#pv-areas', title:'The price sheet', body:'Every town, grouped by zone, with a column for each bin size. The big number is the all-in price with tax (and, on 14 and 20 yard bins, the first tonne of dump fee); the small one is before tax.' },
    { sel:'#pv-rail-host', title:'Quote a customer', body:'Click any price on the sheet to build the quote here: bin price, dump fee and its 15% tariff, HST, the all-in total and the deposit, plus competitor prices and a script to read on the phone. Book this opens a new bin job with the town and size filled in.' },
    { sel:'#view-pricing .pv-hero-actions', title:'Prices and competitors', body:"+ Add Competitor saves another company's prices so they show beside ours. Managers also see Edit Our Prices, where the rates on this sheet are set." },
    { sel:'#pv-compare-btn', title:'Competitor comparison', body:'Opens full tables comparing competitor bin and junk removal prices against ours.' }
  ]},
  { view:'drdcalc', label:'Furniture Quote', icon:'🛋️', section:'Quote a job', summary:'Price a furniture pickup item by item while the customer is on the phone.', steps:[
    { sel:'#drdc-search', title:'Find an item', body:'Type what the customer has (sofa, mattress, dresser) and the list narrows to match.' },
    { sel:'#drdc-grid', title:'Item list', body:'Every item we take, by category, with what the customer pays, the tax receipt value and the space it takes. Tap + or − to set how many.' },
    { sel:'#drdc-truck-frame', title:'The truck', body:'Fills up as you add items. Underneath: how full it is, items on board, rough minutes to load and how many trips it takes, with a warning if it will not fit in one truck.' },
    { sel:'#drdc-town', title:'Zone minimum', body:"Type the pickup town. If the items come to less than that town's zone minimum, Customer Pays goes up to the minimum." },
    { sel:'#view-drdcalc .drdc-quote', title:'The quote', body:'Customer Pays before tax, HST, the total, and the donation tax receipt value. Copy puts the quote and item list on the clipboard; Start a Job opens a new furniture pickup with everything filled in.' },
    { sel:'#drdc-other-rows', title:'Custom items', body:'For something not on the list: type a description, how many, what they pay and the receipt value. + Add custom adds another line.' },
    { sel:'#view-drdcalc .page-header .btn-ghost', title:'Clear', body:'Empties the truck for the next caller. Items stay if you leave the page, and you get a warning if a quote was started over 30 minutes ago.' }
  ]},
  { view:'junkquotes', label:'Junk Quotes', icon:'📞', section:'Quote a job', summary:'See which junk quotes booked and who still needs a call.', steps:[
    { sel:'#jq-root button[onclick="qfTab(\'open\')"]', title:'Need a follow-up', body:"This year's quote visits that have happened but nobody has marked booked or not going ahead. Click it to list them, never-called first." },
    { sel:'#jq-root button[onclick="qfTab(\'booked\')"]', title:'Booked and not going ahead', body:'Booked lists the quotes that became jobs, with a button to open the job. Not going ahead lists the ones that did not (cancelled quotes count too), and you can reopen them from there.' },
    { sel:'[data-tour="junkquotes-list"]', title:'The quotes', body:'Each card shows the customer, the visit date and how long ago, the price and the address. Click the name to open the quote.' },
    { sel:'#jq-root button[onclick^="event.stopPropagation();qfConvert"]', title:'Convert to job', body:'Opens a new job filled in from the quote. Once you save it, the quote is marked booked by itself.' },
    { sel:'#jq-root button[onclick*="\'page\',\'booked\'"]', title:'Already booked', body:'If someone already booked the job by hand, type its job number. The quote is linked to it, and its photos, notes and time estimate are copied over.' },
    { sel:'#jq-root button[onclick*="\'page\',\'note\'"]', title:'Followed up', body:'After you call, type a short note like "left a voicemail". The quote stays on this list, and recent ones come back on the dashboard after 3 days if still open.' },
    { sel:'#jq-root button[onclick^="event.stopPropagation();qfLost"]', title:'Not going ahead', body:'Moves the quote to Not going ahead when the customer says no. Reopen it from there if that was a mistake.' }
  ]},

  // ── Sales ──
  { view:'prospects', label:'Prospects', icon:'🎯', section:'Sales', restricted:true, summary:"Today's sales calls, permit leads and businesses to win.", steps:[
    { sel:'#prospects-page', title:'Prospects', body:"Businesses we want as bin customers but haven't won yet, plus new building permits from the towns. Work it as a call list from the top." },
    { sel:'#prospects-page .jjp-tabs', title:'Tabs', body:'Today is your short call list, Permit leads is new building permits, Towns is every business grouped by town (nearest first), and Follow-ups is calls whose day has come. Towns also has Import a list and Add one.' },
    { sel:'#prospects-page .jjp-score', title:"This week's tally", body:'How many calls and visits have been logged since Monday, how many reached someone, and how many booked a bin.' },
    { sel:'#prospects-page .jjp-list', title:"Today's best calls", body:'Follow-ups come first, then fresh permits, then the best businesses nobody has called yet, up to 10 a day.' },
    { sel:'#prospects-page .jjp-call-acts', title:'How did it go?', body:"Tap the number to call, then tap Booked, No answer (back tomorrow), Call back (back in a week) or Not interested, and the next call moves up. Booked doesn't create the job, so still book the bin from New Job." },
    { sel:'#prospects-page .jjp-door', title:'Business details', body:'Shows who to ask for, a line to open with, the 14-yard price and how low you can take the rental. Log it records an in-person visit.' }
  ]},

  // ── Trucks & Runs ──
  { view:'livejobs', label:'Live Jobs', icon:'⏱️', section:'Trucks & Runs', summary:"Today's bin work and where the trucks are, live.", steps:[
    { sel:'#lj-pulse', title:'Live and updating', body:'The green dot and time show when the board last refreshed. The job list redraws every minute and truck positions every 30 seconds.' },
    { sel:'#lj-map', title:'Live map', body:"Orange outlines are today's bin drop-off and pick-up sites. Trucks show as initials: blue driving, green on site, red flashing when over time. Hover a truck for its speed or minutes on site." },
    { sel:'#lj-focus-toggle', title:'Auto-focus', body:'When ticked, the map zooms to a job site the moment a truck arrives or leaves, and a banner says who arrived where.' },
    { sel:'#lj-overtime-min', title:'Over-time after', body:'Minutes a truck can sit at a site (90 by default) before that job is marked Issue and its truck turns red.' },
    { sel:'#lj-stats', title:'Day totals', body:"Today's bin Drop-offs and Pick-ups, how many are Done and To go, plus an Issues count when a truck runs over time." },
    { sel:'#lj-list', title:'Bin work by driver', body:'Every bin drop-off and pick-up for today, grouped by driver with Unassigned first. Each row shows Not Started, En Route, On Site, Complete or Issue; click it to zoom the map there and open the job.' }
  ]},
  { view:'dispatch', label:'Dispatch', icon:'🚚', section:'Trucks & Runs', summary:'Plan which driver takes each bin drop and pickup.', steps:[
    { sel:'#view-dispatch .dm-day', title:'Pick the day', body:'Use the arrows to step to the day you are planning. The chips beside it count the stops still needing a driver, the total stops, and drops versus pickups.' },
    { sel:'#view-dispatch .dm-mapc', title:'The map', body:'Every bin drop (circle) and pickup (square) for the day, plus the yard and the dump. The number is the bin size and the colour is the driver; a dashed outline means nobody has it yet.' },
    { sel:'#view-dispatch .dm-wait', title:'Needs a driver', body:'Every stop with no driver yet, with a count. It turns green and says Every stop has a driver once they are all given out.' },
    { sel:'#view-dispatch .dm-crew', title:'Driver cards', body:'Click a driver to pick them, then click stops on the map or in Needs a driver to give them out (it asks before saving). The card shows their stops, time on the road and a load bar; click one of their stops to take it off.' },
    { sel:'#view-dispatch .dm-off', title:'Also working?', body:'Tap + and a name to add someone to this day so they get a card. A driver who already has a stop that day is added for you.' },
    { sel:'#view-dispatch .dm-seg', title:'Map, Canvas or List', body:'Switch how the day is laid out. Canvas and List also have Auto-assign the rest and Replan the whole day buttons. Your choice is remembered on this computer.' },
    { sel:'#view-dispatch .dm-btn', title:'Undo', body:'Puts the drivers back to how they were before the most recent change, whoever made it. It shows what will change and asks first.' }
  ]},
  { view:'vehicles', label:'Vehicles', icon:'🚛', section:'Trucks & Runs', summary:'The fleet command center for your trucks.', steps:[
    { sel:'#fleet-add-vehicle-btn', title:'Add Vehicle button', body:'Add a new truck or van to the fleet so you can start tracking its oil changes, maintenance and availability.' },
    { sel:'#fleet-tab-btn-vehicles', title:'Vehicles / Maintenance tabs', body:'Switch between the per-vehicle Vehicles view and the fleet-wide Maintenance schedule. You will spend most of your time on the Vehicles tab.' },
    { sel:'#vehicle-inbox', title:'Needs attention', body:'Lists trucks with oil overdue or due soon, safety stickers expiring, and reported problems, with ✅ Mark serviced or ✓ Fixed right there.' },
    { sel:'#vehicle-filters', title:'Filter + view', body:'Filter chips — All, Good, Needs service, or In the shop, each with a live count — plus a Cards / List view toggle.' },
    { sel:'#vehicles-list', title:'Truck view', body:"Pick a truck from 'The fleet — tap to focus' list to show it large: oil life, safety sticker, odometer, crew today and ongoing problems, with 🔧 Send to shop and ✅ Mark oil serviced buttons." }
  ]},
  { view:'damage', label:'Damage Reports', icon:'⚠️', section:'Trucks & Runs', summary:'A log of property-damage incidents.', steps:[
    { sel:'#damage-sub', title:'Reports summary', body:'The line under the title updates live to show how many reports exist and how many are still open versus resolved.' },
    { sel:'#view-damage .page-header button', title:'+ New Damage Report', body:'Click whenever a crew damages something on a job — a fence, a wall, a driveway. It opens a form to log what happened, attach photos, and record the cost.' },
    { sel:'#damage-filters', title:'Status filter chips', body:'Toggle between All, Open, and Resolved reports. Each chip shows a live count so you can focus on the claims that still need follow-up.' },
    { sel:'#damage-list', title:'Report list', body:'Each incident is a card with a photo, Open or Resolved badge, job, customer, crew, date and cost. Click a card to open it; set Status to Resolved there.' }
  ]},
  { view:'crew', label:'Crew Schedule', icon:'👷', section:'Trucks & Runs', summary:'Which jobs each crew member is on this week, plus their time off.', steps:[
    { sel:'#crew-page-sub', title:'Page summary', body:'Shows how many people are on the schedule. Only people with Junk / Bins switched on in Team appear here.' },
    { sel:'[data-tour="crew-howto"]', title:'How it works', body:'Each row is a person and each column a day. Jobs appear here when someone is assigned on the job or in Dispatch; you do not book jobs on this page.' },
    { sel:'#view-crew div:has(> button[onclick="crewShiftWeek(-1)"])', title:'Pick the week', body:'Use the arrows to go a week back or forward, and Today to jump back to this week.' },
    { sel:'[data-tour="crew-grid"]', title:'Schedule grid', body:"Coloured chips are that person's jobs for the day; click one to open the job. Red and amber chips are time off; click one to remove it." },
    { sel:'#crew-page-list td div[onclick^="openCrewBookoff"]', title:'+ off (book time off)', body:'Click + off in any day to book that person off for the whole day or a time window, with a reason like Sick, Vacation or Appointment. The dashboard crew strip shows it, and anyone assigning them that day gets a warning.' }
  ]},

  // ── Office ──
  { view:'documents', label:'Documents', icon:'📄', section:'Office', summary:'Printable agreements and forms for customers.', steps:[
    { sel:'#documents-list', title:'Forms and agreements', body:'Every form we hand to customers, grouped into Bins, Furniture, and Junk & Donations. Tap a card to open it in a new tab to print or email.' },
    { sel:'#documents-list a[href*="Bin%20Rental%20Agreement"]', title:'Bin Rental Agreement', body:'The customer signs this before the bin is dropped off. It covers the rental terms and the swap and pickup policy.' },
    { sel:'#documents-list a[href*="Junk%20Quote%202026"]', title:'Junk Quote Form', body:'A blank estimate sheet to hand the customer on site before booking.' },
    { sel:'#documents-list a[href$=".docx"]', title:'Typed Quote (Word)', body:'This one is a Word file, so it downloads instead of opening. Fill it in on the computer and email it for bigger jobs that need a written total.' }
  ]},
  { view:'writtenquotes', label:'Written Quotes', icon:'✍️', section:'Office', restricted:true, summary:'Type up a quote and download it as a PDF.', steps:[
    { sel:'#wq-root', title:'Written Quotes', body:"Typed quotes for customers, saved here and downloaded as a PDF to attach to an email. It's separate from the crew's on-site Junk Quote sheet." },
    { sel:'#wq-root button[onclick="wqNew()"]', title:'New quote button', body:'Starts a blank quote: customer, job site, the job, and one line per charge. HST is added for you, and a preview of the PDF updates when you stop typing.' },
    { sel:'#wq-root .filters-bar', title:'Search and filter', body:'Search by customer, address or quote number, and switch between All, Drafts and Sent.' },
    { sel:'#wq-list', title:'Your quotes', body:'Each row shows the quote number, customer, site, date and total, tagged Draft or Sent. Open one, use Download PDF to get the file, then Mark as sent once it has gone out.' }
  ]},
  { view:'suggestions', label:'Suggestions', icon:'📌', section:'Office', summary:'A sticky-note board for ideas, requests and things to fix.', steps:[
    { sel:'#suggestions-page', title:'The note board', body:'Anyone can stick a note here: an idea, a request, or something that needs fixing. Only Jake can reply to a note, mark it done or take it down.' },
    { sel:'#suggestions-page .sugg-compose', title:'Post a note', body:'Type what should be added or fixed, then press 📌 Post it. Your name and the date go on the note for you.' },
    { sel:'#suggestions-page button[onclick="BinProblem.open()"]', title:'Bin problems', body:'If it is about a bin (damage, paint or decals), use ⚠ Report it on the bin instead. That flags the bin itself so it gets fixed.' },
    { sel:'#suggestions-page .sugg-grid:not(.sugg-file-body)', title:'Open notes', body:'Newest first, each showing who posted it and when. 🔧 On it means Jake has started, and his reply shows on the note.' },
    { sel:'#suggestions-page .sugg-file', title:'Done notes by month', body:'Finished notes are filed in a folder for the month they were done. Click a folder to open it.' }
  ]},
  { view:'messages', label:'Messages', icon:'💬', section:'Office', summary:'Leave each other notes across shifts.', steps:[
    { sel:'#messages-page', title:'Messages', body:'Notes between the office team: to one person, or to Everyone as a shift handover. Anyone who turned on Notifications gets a phone alert for a new message.' },
    { sel:'#msg-list', title:'Conversations', body:'Everyone is always at the top; below it, one row per person with the newest conversation first. An orange number means messages you have not read yet.' },
    { sel:'#msg-scroll', title:'The conversation', body:'Your own messages sit on the right in green. Under each it says Sent or Seen, and on Everyone posts it lists who has seen it.' },
    { sel:'#msg-body', title:'Write a message', body:'Type here and press Send, or Ctrl+Enter. It goes to whoever is open on the left.' },
    { sel:'#msg-job', title:'Link a job', body:'Type a job number to attach it. It is checked before sending, and the other person can click it to open the job.' }
  ]},

  // ── Bookings & Email ──
  { view:'bookings', label:'Bookings', icon:'📝', section:'Bookings & Email', restricted:true, summary:'Jobs entered into the system, by day and by person.', steps:[
    { sel:'#view-bookings .page-header > div:last-child', title:'Pick the dates', body:'Choose Today, Yesterday, This Week (from Sunday), This Month, or Custom to set your own start and end dates.' },
    { sel:'[data-tour="bk-hero"]', title:'Jobs booked', body:'How many jobs were typed into the system on those dates. It goes by when the job was entered, not the day the work happens.' },
    { sel:'[data-tour="bk-users"]', title:'By user', body:'How many jobs each person entered, with medals for the top three.' },
    { sel:'[data-tour="bk-week"]', title:'Last 7 days', body:'One bar per day for the seven days ending on the last date you picked, so busy and quiet days stand out.' },
    { sel:'[data-tour="bk-list"]', title:'Bookings list', body:'Every job entered on those dates: customer, service, service date, who booked it and when. Cancelled ones are crossed out; click a row to open the job.' }
  ]},
  { view:'emailtemplates', label:'Email Templates', icon:'✉️', section:'Bookings & Email', restricted:true, summary:'The standard wording for customer emails and texts.', steps:[
    { sel:'#view-emailtemplates .etpl-side', title:'Pick a template', body:'One for each kind of message: bin drop-off, pick-up, extension, junk removal, cancellations, review requests and more. Staff start from this wording when they hit Email on a job.' },
    { sel:'#view-emailtemplates .etpl-chips', title:'Customer details', body:"Click one to drop it in where your cursor is, like the customer's name or the drop-off date. It fills in with the real customer's details when the email goes out." },
    { sel:'#etpl-body', title:'Message', body:'The email itself. Review Text is the exception: it goes out as a text message, so keep it short.' },
    { sel:'#view-emailtemplates .etpl-prev', title:'Preview', body:'Shows the message filled in for a sample customer, so you can check it reads right before saving.' },
    { sel:'#etpl-save-btn', title:'Save Templates', body:'Nothing changes until you press this. Then everyone sends the new wording.' }
  ]},

  // ── Price Lists ──
  { view:'ourprices', label:'Bin & Junk Prices', icon:'🏷️', section:'Price Lists', restricted:true, summary:'Set the prices behind the pricing sheet, town by town.', steps:[
    { sel:'#op-tab-btn-prices', title:'Prices tab', body:'Where you change our prices. Owners also get a Margin Console tab beside it to see what a price really earns.' },
    { sel:'#ourprices-content .op-picker', title:'Pick a town', body:'Towns are grouped by zone. Click one to edit its prices; the pencil renames it, ✕ deletes it, and + Add Town adds a new one.' },
    { sel:'#ourprices-content', title:"The town's prices", body:'Bin rental prices for each size, plus the zone, drive time from the yard and dump fee per tonne (the first tonne is included in 14 and 20 yard quotes; dirt and concrete bins are flat rate). Below that, junk removal from a minimum load up to a full truck.' },
    { sel:'#op-tab-prices .pv-hero-actions .btn-primary', title:'Save Prices', body:"Saves this town's prices and updates the pricing sheet straight away. Save before you click another town, or the changes are lost." }
  ]},

  // ── Reports ──
  { view:'analytics', label:'Analytics', icon:'📈', section:'Reports', restricted:true, summary:'Business insights across all your jobs.', steps:[
    { sel:'.ana-report-controls', title:'Monthly report', body:'Pick a month and click Generate to open a PDF business report, or 📧 Email to download it and send it out.' },
    { sel:'#atabs-analytics', title:'Period tabs', body:'Choose Week, Month, Year or All Time; the ‹ › arrows step back and forward. Everything below recalculates.' },
    { sel:'#an-month-pickers .an-compare-btn', title:'⇄ Compare', body:'Normally numbers compare to the previous period. Click ⇄ Compare to pick a different period to measure against.' },
    { sel:'#ana-hero', title:'The verdict', body:'Total jobs for the period with the change from the comparison period, a breakdown by service, and a trend line. Mid-period it also says how far through you are and whether you are ahead.' },
    { sel:'#yoy-tracker', title:'This month vs last year', body:'Bins, junk and furniture pickups from the 1st to today, against the same days last year. BEAT! shows when you are ahead.' },
    { sel:'#busiest-grid', title:'Busiest Days', body:'How many jobs land on each day of the week, so you can see your busiest days and staff for them.' },
    { sel:'.analytics-grid', title:'Insight charts', body:'Jobs Over Time, New vs Returning Customers, Records & Highlights, Bins by Size, Jobs by City, Referral Sources, Service Mix by Year and Bin Turnover Rate.' }
  ]},
  { view:'leaderboard', label:'Driver Leaderboard', icon:'🏆', section:'Reports', restricted:true, summary:'Ranks drivers by safety and efficiency.', steps:[
    { sel:'#lb-page-tab-vehicles', title:'Vehicles / Crew toggle', body:'Switches the whole page between scoring individual trucks and scoring crews. Flip to Crew to see how each team is doing instead of each vehicle.' },
    { sel:'#view-leaderboard .lb-period-btn.active', title:'Time period', body:'Choose Today, Week, Month, Quarter, Year or Custom, then pick the date beside it. Everything below recalculates.' },
    { sel:'#lb-winner-banner', title:'Top performer', body:'The safest truck or crew for the period, with average safety score, kilometres, days active and events.' },
    { sel:'#lb-stat-cards', title:'Summary stat cards', body:'Fleet-wide totals: average safety score, total events, how many had a clean record, total distance, and total drive time.' },
    { sel:'#lb-charts-row', title:'Safety & events charts', body:"The left chart tracks how each truck's safety score has moved over time; the right breaks down incidents (hard braking, speeding) by type." },
    { sel:'#lb-extra-charts-row', title:'Efficiency charts', body:'Idle time versus actual drive time, and total kilometres driven per truck — useful for spotting wasted fuel and uneven workloads.' },
    { sel:'#lb-improvement-section', title:'Improvement Tracker', body:'Compares the first half of the period against the second half to show whether each driver is getting safer or sliding.' },
    { sel:'#page-leaderboard', title:'Rankings', body:'Every truck or crew ranked by safety score (90+ great, 70–89 okay, under 70 poor), top three with medals, each showing its braking, speeding and other event counts plus distance and drive time.' }
  ]},
  { view:'utilization', label:'Bin Utilization', icon:'📉', section:'Reports', restricted:true, summary:'How hard your bins are working.', steps:[
    { sel:'#util-reco-top', title:'Recommendation banner', body:'The headline verdict — like Healthy utilization or Low utilization, consider promotions — based on how busy the fleet is. Read this first.' },
    { sel:'#utm-util', title:'Overall Utilization', body:"What share of your fleet's available days were actually rented over the last 90 days. Higher means your bins are out earning instead of sitting in the yard." },
    { sel:'#util-metrics .metric-box:last-child', title:'Fleet deployment', body:'A live snapshot of right now: how many bins are out on jobs, how many are back in the yard, and your total fleet, with a percentage-deployed bar.' },
    { sel:'#util-by-size', title:'Utilization by size', body:'A bar chart of what percent of the time each size (4, 7, 14, 20 yard) is rented. Tells you which sizes are workhorses and which are underused.' },
    { sel:'#util-by-city', title:'Utilization by city', body:'Ranks the cities where your bins spend the most rented days, so you can see where demand is strongest.' },
    { sel:'#util-idle', title:'Idle vs Active', body:'Lists any bin sizes not rented in 30 days, with a count of idle bins, so you can act on dead inventory.' },
    { sel:'#util-summary', title:'Fleet Planning Summary', body:'The full breakdown: the bin-days math, a per-size scorecard, plus your highest-utilization size and average rental length.' }
  ]},
  { view:'advisor', label:'AI Advisor', icon:'💡', section:'Reports', restricted:true, summary:'Actionable ideas to grow the business.', steps:[
    { sel:'#advisor-run-btn', title:'Run Analysis / Refresh', body:'Reads your job, fleet and customer data and builds the recommendations. It runs by itself the first time you open this tab; give it a few seconds before clicking Next.' },
    { sel:'#advisor-ai', title:'AI Analyst', body:'Full Analysis, Quick Digest and Rank Win-back Calls ask the AI to explain the numbers, or type your own question and click Ask.' },
    { sel:'#advisor-snapshot', title:'Business snapshot', body:'Headline numbers: total jobs, year-over-year growth, repeat rate, average days between visits, number of 14-yard bins and 14-yard demand share.' },
    { sel:'#advisor-filter', title:'Filter chips', body:'Show All, Urgent, Opportunities or Good news; each chip shows how many there are.' },
    { sel:'#advisor-cards', title:'Recommendations', body:'Advice cards, most important first. Each has a priority tag, a plain-English explanation and a Next step.' },
    { sel:'#advisor-showall', title:'Show all', body:'Only the top 8 show at first; this button reveals the rest.' }
  ]},

  // ── People ──
  { view:'team', label:'Team', icon:'🪪', section:'People', restricted:true, summary:'The master list of everyone who works here.', steps:[
    { sel:'#team-page', title:'One list for everyone', body:'Everyone who works here, on the junk side or for Jeff White Group, is set up on this one list. Changes flow straight to Dispatch, the Crew Schedule and the Jeff White Group schedule.' },
    { sel:'#team-new-name', title:'Add a person', body:'Type their name, tick Junk / Bins, Jeff White Group or both, then press Add person. Jeff White Group people go straight onto that schedule.' },
    { sel:'#team-page tbody tr', title:"A person's row", body:"Click someone's initials to pick their colour, or ✎ to rename them. The Crew dropdown groups them on the Jeff White Group schedule, and MGR badges them as that crew's manager." },
    { sel:'#team-page thead', title:'Where they work', body:'Click a pill on a row to switch it on or off. Junk / Bins puts them in Dispatch, the Crew Schedule and job pickers; JWG puts them on the Jeff White Group schedule and Staff Check-In; Summer and Winter mark the seasons they work.' },
    { sel:'#team-page button[onclick*="\'active\'"]', title:'Removing someone', body:'Switching Active off removes a person. Their history is kept, but their Jeff White Group shifts from today on are cleared, and it asks you to confirm first.' },
    { sel:'#team-page button[onclick^="TeamMgr.openGift"]', title:'Gift cards', body:'Shows how many gift cards each person has been given. Click to log a new one with the card type, how many and why.' }
  ]},
  { view:'staffcheckin', label:'Staff Check-In', icon:'🙂', section:'People', restricted:'owner', summary:"Rate how each crew member's day went and see the pattern over time.", steps:[
    { sel:'#sc-page', title:'Daily check-in', body:"Rate each Jeff White Group crew member's day: 1 bad, 2 average, 3 good. Every day counts as a 2 until you change it, so you only mark the good and bad days." },
    { sel:'[data-tour="sc-view"]', title:'Cards or grid', body:'Crew cards gives each person a card with a calendar of coloured squares. Team grid puts everyone on one row each, to compare side by side.' },
    { sel:'[data-tour="sc-history"]', title:'How far back', body:'Choose how many weeks the squares cover: 4 to 24 weeks, Year to Date, or All. Type a number in the # box and press Enter for any other length.' },
    { sel:'#sc-page .sc-crew-card', title:'Rate today', body:"Tap 1, 2 or 3 on the top row of a person's card to rate today. Picking a 1 or a 3 opens a box for an optional comment." },
    { sel:'#sc-page span[onclick^="StaffRatings.summary"]', title:'Past days and summary', body:"Click any square to rate or fix that day. Click a person's name for their 12-month summary of good and bad days, with comments." },
    { sel:'#sc-page button[onclick^="StaffRatings.toggleManage"]', title:'Manage crew', body:'Shows Hide buttons so you can stop tracking someone. Hidden people are listed at the bottom with a Show button to bring them back.' }
  ]},

  // ── Jeff White Group ──
  { view:'jwg:inventory', label:'Inventory', icon:'📦', section:'Jeff White Group', summary:'The back-shop stock of tools, parts and supplies.', steps:[
    { sel:'#view-jwgscheduler button[onclick="JWGInv.openAddInventoryItem()"]', title:'Add item', body:'Add a new part or supply with its count, the minimum to keep on hand, its unit, price and where to buy it.' },
    { sel:'#view-jwgscheduler button[onclick="JWGInv.openManageCategories()"]', title:'Manage categories', body:'Add or remove the categories items are sorted into.' },
    { sel:'#view-jwgscheduler button[onclick="JWGInv.printInventoryShoppingList()"]', title:'Print list', body:'Prints a shopping list of every item at or below its minimum.' },
    { sel:'#view-jwgscheduler .si-filter-bar', title:'Search & filters', body:'Search by item name or part number, or narrow the list to one category or one status: In stock, Low, Out, Ordered, or Low or out.' },
    { sel:'#view-jwgscheduler .inv-grid', title:'Item cards', body:'One card per item, with out-of-stock and low items first. Each shows the count, the minimum and a status badge.' },
    { sel:'#view-jwgscheduler .inv-card-adjust', title:'Update a count', body:'Use − and + as things are used or come in, or Set count after a shelf count. Mark Ordered once you have ordered more, then Restocked when it arrives.' }
  ]},
  { view:'jwg:clothing', label:'Clothing', icon:'👕', section:'Jeff White Group', summary:'Work clothing designs, who has what, and stock.', steps:[
    { sel:'#view-jwgscheduler .cl-tabs', title:'Designs, People, Stock', body:"Designs is the shelf of every shirt or jacket, and People shows each person's sizes and what they have. Stock is where you count what is on hand." },
    { sel:'#view-jwgscheduler .cl-shelf', title:'Design shelf', body:"Each card shows the design's photo, company, how many are in stock and who has one." },
    { sel:'#view-jwgscheduler .cl-design-btns', title:'Hand out', body:'Hand out opens a list of staff: tick who gets one, check their size (it shows how many are left) and save. It comes off the stock automatically.' },
    { sel:'#view-jwgscheduler .cl-design-add', title:'Add a design', body:'Add a new piece of clothing. You can add its photo now or later.' }
  ]}
];

// Task guides that open the real New Job form and walk it field-by-field, one per
// pickable service type. Played via _startJobGuide (opens the form + sets the service,
// then spotlights the fields). The full page tour does NOT include these.
var JOB_GUIDES = [
  { id:'job-bin', label:'Create a bin rental', icon:'🚛', service:'Bin Rental', steps:[
    { sel:'#f-svc-picker', title:'Pick the service', body:'Open New Job, then choose Bin Rental here — the rest of the form changes to match.' },
    { sel:'#f-client-search', title:'Existing customer?', body:'If they have booked before, search their name, phone, business or address here and pick them to autofill all their saved details.' },
    { sel:'#f-names-wrap', title:'New customer', body:"Otherwise type the customer's name here, adding phone and email rows as needed." },
    { sel:'#f-addr', title:'Address', body:'Enter the drop-off address and city — this is where the bin goes, and it pins on the Bin Map.' },
    { sel:'#bin-extra', title:'Bin, dates & price', body:'Pick the bin size, set the drop-off and pickup dates (or mark it Will Call), and assign a specific bin. The price fills in from your rates.' },
    { sel:'#f-notes', title:'Notes', body:'Add any access notes or special instructions for the driver.' },
    { sel:'#save-btn', title:'Save the job', body:"Save and it lands on today's board, the calendar, and the bin fleet." }
  ]},
  { id:'job-junk', label:'Create a junk removal', icon:'🗑️', service:'Junk Removal', steps:[
    { sel:'#f-svc-picker', title:'Pick the service', body:'Open New Job and choose Junk Removal.' },
    { sel:'#f-client-search', title:'Existing customer?', body:'If they have booked before, search their name, phone, business or address here and pick them to autofill their details.' },
    { sel:'#f-names-wrap', title:'New customer', body:"Otherwise type the customer's name, phone and email here." },
    { sel:'#f-addr', title:'Address', body:'Enter the job address and city.' },
    { sel:'#junk-schedule-wrap', title:'Job date & time', body:'Set when the crew is booked to do the haul.' },
    { sel:'#items-wrap', title:'What you are hauling', body:'List the items or load so the crew knows what to expect and how big the job is.' },
    { sel:'#junk-removal-pricing-wrap', title:'Price', body:'Enter the quoted and actual price for the removal.' },
    { sel:'#save-btn', title:'Save the job', body:'Save and it shows on the board and the calendar.' }
  ]},
  { id:'job-quote', label:'Create a junk quote', icon:'📋', service:'Junk Quote', steps:[
    { sel:'#f-svc-picker', title:'Pick the service', body:'Open New Job and choose Junk Quote — for when a customer wants an on-site estimate before booking.' },
    { sel:'#f-client-search', title:'Existing customer?', body:'If they have booked before, search their name, phone, business or address here and pick them to autofill their details.' },
    { sel:'#f-names-wrap', title:'New customer', body:"Otherwise type the customer's name and contact details here." },
    { sel:'#f-addr', title:'Address', body:'Enter where the quote visit happens.' },
    { sel:'#junk-schedule-wrap', title:'Quote date & time', body:'Set when someone goes out to look at the job.' },
    { sel:'#quote-amount-wrap', title:'Quote amount', body:'Record the estimate you gave so it is ready if they book.' },
    { sel:'#save-btn', title:'Save the quote', body:'Save and it is tracked under Quotes on the All Jobs page.' }
  ]},
  { id:'job-furn', label:'Create a furniture pickup', icon:'🛋️', service:'Furniture Pickup', steps:[
    { sel:'#f-svc-picker', title:'Pick the service', body:'Open New Job and choose Furniture Pickup.' },
    { sel:'#f-client-search', title:'Existing customer?', body:'If they have booked before, search their name, phone, business or address here and pick them to autofill their details.' },
    { sel:'#f-names-wrap', title:'New customer', body:"Otherwise type the customer's name and contact details here." },
    { sel:'#f-addr', title:'Address', body:'Enter the pickup address and city.' },
    { sel:'#fb-schedule-wrap', title:'Pickup date & time', body:'Set when the crew collects the furniture.' },
    { sel:'#items-wrap', title:'Items', body:'List the pieces being picked up and their condition.' },
    { sel:'#drd-inline-wrap', title:'Donate / dispose', body:'Work out what gets donated versus dumped, and the disposal cost.' },
    { sel:'#save-btn', title:'Save the job', body:'Save and it lands on the board and the calendar.' }
  ]},
  { id:'job-land', label:'Create an extra job', icon:'🌿', service:'Extra Jobs', steps:[
    { sel:'#f-svc-picker', title:'Pick the service', body:'Open New Job and choose Extra Jobs.' },
    { sel:'#f-client-search', title:'Existing customer?', body:'If they have booked before, search their name, phone, business or address here and pick them to autofill their details.' },
    { sel:'#f-names-wrap', title:'New customer', body:"Otherwise type the customer's name and contact details here." },
    { sel:'#f-addr', title:'Address', body:'Enter the job address and city.' },
    { sel:'#junk-schedule-wrap', title:'Job date', body:'Set the job date — or tick the no-date-yet box to keep it as a possible job until scheduled.' },
    { sel:'#items-wrap', title:'Work & materials', body:'Note the work to be done and any materials needed.' },
    { sel:'#save-btn', title:'Save the job', body:'Save and it shows on the board and the calendar.' }
  ]}
];

var _helpSection = 'All';
var _helpQuery = '';
var _seq = [];
var _seqI = 0;
var _seqView = null;
var _seqDir = 1;
var _ringRect = null;

function helpSections(){
  // The sidebar's own headings, in sidebar order.
  var order = ['Create a job','Daily','Quote a job','Sales','Trucks & Runs','Office','Bookings & Email','Price Lists','Reports','People','Jeff White Group'];
  var present = {};
  if(JOB_GUIDES.length) present['Create a job'] = 1;
  accessiblePages().forEach(function(p){ present[p.section] = 1; });
  return ['All'].concat(order.filter(function(s){ return present[s]; }));
}

// restricted:true = admin pages (canAccessAnalytics); restricted:'owner' = owner pages
// (canAccessOwner), the same gates go() uses, so nobody is toured round a page they can't open.
function accessiblePages(){
  return PAGE_TOURS.filter(function(p){
    if(!p.restricted) return true;
    if(p.restricted === 'owner') return canAccessOwner();
    return canAccessAnalytics();
  });
}

// A tour's view is a go() page name, or 'jwg:<tab>' for a Jeff White Group page
// (Schedule, Lawn & Grounds, Snow & Ice, Inventory, Clothing), which open with goJwg().
function _goTourView(view){
  if(view.indexOf('jwg:') === 0) goJwg(view.slice(4));
  else go(view);
}

function openHelp(){
  _helpSection = 'All';
  _helpQuery = '';
  var s = document.getElementById('hm-search'); if(s) s.value = '';
  renderHelpChips();
  renderHelpGrid();
  openM('help-modal');
}

function renderHelpChips(){
  var host = document.getElementById('hm-chips'); if(!host) return;
  host.innerHTML = helpSections().map(function(c,i){
    return '<button class="hm-chip'+(c===_helpSection?' active':'')+'" onclick="setHelpSectionIdx('+i+')">'+_helpEsc(c)+'</button>';
  }).join('');
}

function setHelpSectionIdx(i){ _helpSection = helpSections()[i]; renderHelpChips(); renderHelpGrid(); }

function onHelpSearch(v){ _helpQuery = (v||'').trim().toLowerCase(); renderHelpGrid(); }

function _helpTile(onclick, icon, label, count){
  return '<button class="hm-tile" onclick="'+onclick+'">'+
    '<div class="hm-thumb">'+icon+'</div>'+
    '<div class="hm-tile-body"><h4>'+_helpEsc(label)+'</h4>'+
    '<div class="hm-tile-meta"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>'+count+' steps</div></div>'+
    '</button>';
}

function renderHelpGrid(){
  var grid = document.getElementById('hm-grid'); if(!grid) return;
  var pages = accessiblePages();
  if(_helpQuery){
    var results = [];
    JOB_GUIDES.forEach(function(g,ji){
      g.steps.forEach(function(st,si){
        var hay = (g.label+' '+st.title+' '+st.body).toLowerCase();
        if(hay.indexOf(_helpQuery)!==-1) results.push({job:true, idx:ji, si:si, icon:g.icon, title:st.title, label:g.label});
      });
    });
    pages.forEach(function(p,pi){
      p.steps.forEach(function(st,si){
        var hay = (p.label+' '+st.title+' '+st.body).toLowerCase();
        if(hay.indexOf(_helpQuery)!==-1) results.push({job:false, idx:pi, si:si, icon:p.icon, title:st.title, label:p.label});
      });
    });
    document.getElementById('hm-chips').style.display = 'none';
    if(!results.length){ grid.className='hm-results'; grid.innerHTML = '<div class="hm-empty">No matches. Try another word.</div>'; return; }
    grid.className = 'hm-results';
    grid.innerHTML = results.slice(0,40).map(function(r){
      var oc = r.job ? ('playFromJobResult('+r.idx+','+r.si+')') : ('playFromResult('+r.idx+','+r.si+')');
      return '<button class="hm-result" onclick="'+oc+'">'+
        '<span class="hm-result-ico">'+r.icon+'</span>'+
        '<span class="hm-result-txt"><span class="hm-result-title">'+_helpEsc(r.title)+'</span>'+
        '<span class="hm-result-page">'+_helpEsc(r.label)+'</span></span>'+
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'+
        '</button>';
    }).join('');
    return;
  }
  document.getElementById('hm-chips').style.display = '';
  grid.className = 'hm-grid';
  var html = '';
  if(_helpSection==='All' || _helpSection==='Create a job'){
    JOB_GUIDES.forEach(function(g,ji){ html += _helpTile('playJobGuide('+ji+')', g.icon, g.label, g.steps.length); });
  }
  if(_helpSection!=='Create a job'){
    pages.filter(function(p){ return _helpSection==='All' || p.section===_helpSection; }).forEach(function(p){
      html += _helpTile('playPageIdx('+PAGE_TOURS.indexOf(p)+')', p.icon, p.label, p.steps.length);
    });
  }
  grid.innerHTML = html;
}

function _stepsFor(p){
  return p.steps.map(function(s){ return { view:p.view, sel:s.sel, title:s.title, body:s.body }; });
}

function playPageIdx(gi){
  var p = PAGE_TOURS[gi]; if(!p) return;
  closeM('help-modal');
  var steps = _stepsFor(p);
  setTimeout(function(){ playSequence(steps, 0); }, 200);
}

function playFromResult(pi, si){
  var p = accessiblePages()[pi]; if(!p) return;
  closeM('help-modal');
  var steps = _stepsFor(p);
  setTimeout(function(){ playSequence(steps, si); }, 200);
}

// Job guides open the real New Job form, set the service, then spotlight its fields.
// Steps carry no view (view:null) so the engine never navigates away from the form.
function _startJobGuide(g, startIdx){
  if(typeof newJob === 'function') newJob();
  if(typeof setFormSvc === 'function') setFormSvc(g.service);
  var steps = g.steps.map(function(s){ return { view:null, sel:s.sel, title:s.title, body:s.body }; });
  setTimeout(function(){ playSequence(steps, startIdx || 0); }, 240);
}

function playJobGuide(ji){
  var g = JOB_GUIDES[ji]; if(!g) return;
  closeM('help-modal');
  setTimeout(function(){ _startJobGuide(g, 0); }, 220);
}

function playFromJobResult(ji, si){
  var g = JOB_GUIDES[ji]; if(!g) return;
  closeM('help-modal');
  setTimeout(function(){ _startJobGuide(g, si); }, 220);
}

function playFullTour(){
  closeM('help-modal');
  var steps = [];
  accessiblePages().forEach(function(p){ steps = steps.concat(_stepsFor(p)); });
  steps.push({ view:null, sel:'#help-fab', title:'Help is always here', body:"That's the whole tour. Tap this button any time to reopen the guides, replay any page, or search for how to do something." });
  setTimeout(function(){ playSequence(steps, 0); }, 200);
}

function playSequence(steps, startIdx){
  if(!steps || !steps.length) return;
  _seq = steps;
  _seqI = startIdx || 0;
  _seqView = null;
  _seqDir = 1;
  document.getElementById('tour-overlay').classList.add('open');
  renderSeqStep();
}

function renderSeqStep(){
  if(_seqI < 0){ _seqI = 0; }
  if(_seqI >= _seq.length){ endTour(); return; }
  var step = _seq[_seqI];
  if(step.view && step.view !== _seqView){
    _seqView = step.view;
    _goTourView(step.view);
    setTimeout(function(){ anchorSeqStep(ARRIVE_WAITS); }, 150);
  } else {
    anchorSeqStep(0);
  }
}

// waitsLeft: just after switching pages the target may not be drawn yet — many pages
// fetch from the database first (Dispatch, Junk Quotes, Prospects, the JWG pages), and
// one short retry used to skip their whole tour. So keep looking every 200 ms for up to
// ARRIVE_WAITS tries (~3 s). On the same page a missing element is genuinely absent (an
// empty-data step), so skip it immediately; otherwise the tooltip would sit frozen on the
// previous step while the index advances underneath.
var ARRIVE_WAITS = 15;
function anchorSeqStep(waitsLeft){
  var step = _seq[_seqI];
  var retry = function(){
    setTimeout(function(){
      // The person moved on or closed the tour while we waited.
      if(_seq[_seqI] !== step || !document.getElementById('tour-overlay').classList.contains('open')) return;
      anchorSeqStep(waitsLeft - 1);
    }, 200);
  };
  var el = step.sel ? document.querySelector(step.sel) : null;
  if(!el){
    if(waitsLeft > 0){ retry(); return; }
    _skipMissing(); return;
  }
  if(el.scrollIntoView){
    // Tall targets align to the top so the highlight starts where the content does.
    var pre = el.getBoundingClientRect();
    el.scrollIntoView({ block: (pre.height > window.innerHeight*0.7 ? 'start' : 'center'), inline:'nearest' });
  }
  // getBoundingClientRect() forces synchronous layout, so no requestAnimationFrame is
  // needed — and not depending on a frame firing keeps the tour working even when the
  // browser throttles rAF (background tab, heavy page).
  var r = el.getBoundingClientRect();
  if(r.width === 0 && r.height === 0){
    if(waitsLeft > 0){ retry(); return; }
    _skipMissing(); return;
  }
  _placeRing(r);
  _placeTip();
  _updateChrome();
}

function _skipMissing(){
  if(_seqDir < 0){ if(_seqI > 0){ _seqI--; renderSeqStep(); } else { endTour(); } }
  else { if(_seqI < _seq.length-1){ _seqI++; renderSeqStep(); } else { endTour(); } }
}

// Position the highlight ring. For very tall targets the ring is capped so a strip of
// dimmed screen stays free below it for the tooltip — otherwise a full-height element
// fills the viewport, nothing is dimmed, and the tooltip (and its Next button) get lost.
function _placeRing(r){
  var pad = 6, m = 8;
  var vh = window.innerHeight, vw = window.innerWidth;
  var top = Math.max(m, r.top - pad);
  var left = Math.max(m, r.left - pad);
  var h = Math.min(r.height + pad*2, vh - top - m);
  var w = Math.min(r.width + pad*2, vw - left - m);
  var maxH = vh - 160 - top;
  if(maxH > 110 && h > maxH) h = maxH;
  var ring = document.getElementById('tour-ring');
  ring.style.top = top+'px';
  ring.style.left = left+'px';
  ring.style.width = w+'px';
  ring.style.height = h+'px';
  _ringRect = { top:top, left:left, width:w, height:h, right:left+w, bottom:top+h };
}

// Position the tooltip relative to the (possibly capped) ring: right, else left, else
// below, else above, else pinned bottom-right — always fully on screen.
function _placeTip(){
  var tip = document.getElementById('tour-tip');
  var tw = tip.offsetWidth || 300;
  var th = tip.offsetHeight || 170;
  var gap = 12, m = 10;
  var vw = window.innerWidth, vh = window.innerHeight;
  var r = _ringRect || { top:0, left:0, right:0, bottom:0 };
  var left, top;
  if(r.right + gap + tw <= vw - m){ left = r.right + gap; top = r.top; }
  else if(r.left - gap - tw >= m){ left = r.left - gap - tw; top = r.top; }
  else if(r.bottom + gap + th <= vh - m){ left = Math.min(Math.max(m, r.left), vw - tw - m); top = r.bottom + gap; }
  else if(r.top - gap - th >= m){ left = Math.min(Math.max(m, r.left), vw - tw - m); top = r.top - gap - th; }
  else { left = vw - tw - m; top = vh - th - m; }
  if(top + th > vh - m) top = vh - th - m;
  if(top < m) top = m;
  if(left + tw > vw - m) left = vw - tw - m;
  if(left < m) left = m;
  tip.style.left = left+'px';
  tip.style.top = top+'px';
}

function _updateChrome(){
  var step = _seq[_seqI];
  document.getElementById('tour-n').textContent = _seqI+1;
  document.getElementById('tour-tot').textContent = _seq.length;
  document.getElementById('tour-title').textContent = step.title;
  document.getElementById('tour-body').textContent = step.body;
  document.getElementById('tour-back').style.visibility = _seqI===0 ? 'hidden' : 'visible';
  document.getElementById('tour-next').textContent = _seqI===_seq.length-1 ? 'Done' : 'Next';
  var fill = document.getElementById('tour-prog-fill');
  if(fill) fill.style.width = Math.round((_seqI+1)/_seq.length*100)+'%';
}

function tourNext(){ _seqDir = 1; if(_seqI < _seq.length-1){ _seqI++; renderSeqStep(); } else { endTour(); } }
function tourPrev(){ _seqDir = -1; if(_seqI > 0){ _seqI--; renderSeqStep(); } }
function endTour(){ var o = document.getElementById('tour-overlay'); if(o) o.classList.remove('open'); }

function _repositionTour(){
  var step = _seq[_seqI]; if(!step) return;
  var el = step.sel ? document.querySelector(step.sel) : null; if(!el) return;
  var r = el.getBoundingClientRect();
  if(r.width || r.height){ _placeRing(r); _placeTip(); }
}

document.addEventListener('keydown', function(e){
  if(e.key === 'Escape'){
    var o = document.getElementById('tour-overlay');
    if(o && o.classList.contains('open')) endTour();
  }
});
window.addEventListener('resize', function(){
  var o = document.getElementById('tour-overlay');
  if(o && o.classList.contains('open')) _repositionTour();
});
