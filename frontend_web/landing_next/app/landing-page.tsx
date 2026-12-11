'use client';

import PublicHeader from '@/public/header';
import Link from 'next/link';
import Image from 'next/image';
import LinkedInIcon from '@mui/icons-material/LinkedIn';
import FacebookIcon from '@mui/icons-material/Facebook';
import InstagramIcon from '@mui/icons-material/Instagram';
import YouTubeIcon from '@mui/icons-material/YouTube';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import LanguageIcon from '@mui/icons-material/Language';
import { staffPersonas } from './persona-data';
import { mobileAppLinks, publicRoutes } from '@/public/routes';
import {useSession} from '@/shared/session-provider';
import {loginHref} from '@/shared/browser-session';
import AccountControls from '@/shared/account-controls';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MeasuringCylinder } from '@/features/paediatric-calculator/components/measuring-cylinder';
import TierExplainer from './tier-explainer';
import JournalTeaser from './journal-teaser';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, CheckCheck, Clock3, Building2, Users, MessageCircle, FileText, GraduationCap, Smartphone, ShieldCheck, Plus, BriefcaseBusiness, Bell, Pause, Play, ChevronDown } from 'lucide-react';

const roleDwellMs = 6000;

// One section: each card's headline plus the full capability list it covers (was a separate catalogue).
const features = [
  { icon: BriefcaseBusiness, title: 'The right shift. The right fit.', text: 'Post opportunities or explore shifts by location, timing and preferences.', colour: 'pink',
    items: ['Browse public pharmacy opportunities', 'Find shifts by location and dates', 'Apply for suitable shifts from your account', 'Manage active and confirmed shifts'] },
  { icon: Clock3, title: 'Availability, aligned.', text: 'Publish availability and plan coverage around your team’s real capacity.', colour: 'cyan',
    items: ['Discover pharmacy talent', 'Publish professional availability', 'Compare experience and work preferences', 'Keep your profile and onboarding up to date'] },
  { icon: Users, title: 'Your team, connected.', text: 'Bring pharmacy owners, pharmacists and other staff into a shared workspace and calendar.', colour: 'blue',
    items: ['Coordinate rosters and team availability', 'Keep tasks and events in a shared calendar', 'Manage pharmacy memberships', 'Work across authorised pharmacy locations'] },
  { icon: MessageCircle, title: 'Conversations with context.', text: 'Keep chat, announcements and team updates together in Pharmacy Hub.', colour: 'cyan',
    items: ['Six public platform hubs', 'Comments, reactions and community polls', 'Blog articles and pharmacy news', 'Private pharmacy and organisation discussions'] },
  { icon: FileText, title: 'Less invoice admin.', text: 'Create and manage shift invoices with the details already close at hand.', colour: 'purple',
    items: ['Prepare shift invoices', 'Keep invoice records together', 'Review work and payment status', 'Access administration tools according to your role'] },
  { icon: ShieldCheck, title: 'One account, clear access.', text: 'Public pages for everyone, private spaces for your pharmacy, and the right tools for each role.', colour: 'purple',
    items: ['Public pages and private dashboards', 'Owner, pharmacist, intern, pharmacy team and new-to-pharmacy communities', 'Separate editorial publishing responsibilities', 'Authorised organisation and internal staff spaces'] },
];
const officialLinks = [
  ['LinkedIn', 'https://www.linkedin.com/company/chemisttasker/', LinkedInIcon],
  ['Facebook', 'https://www.facebook.com/ChemistTasker', FacebookIcon],
  ['Instagram', 'https://www.instagram.com/chemisttasker_au/', InstagramIcon],
  ['YouTube', 'https://www.youtube.com/@ChemistTasker', YouTubeIcon],
  ['WhatsApp Business', 'https://wa.me/61493012859', WhatsAppIcon],
  ['Website', 'https://www.chemisttasker.com.au', LanguageIcon],
] as const;

const faqs = [
  ['Who is ChemistTasker for?', 'ChemistTasker brings together pharmacy owners, pharmacists, pharmacy assistants, technicians, other staff and organisations. Each role has a workspace suited to its needs.'],
  ['Can I manage more than one pharmacy?', 'The owner workspace includes multi-pharmacy management, so you can organise pharmacy locations and their teams from one account.'],
  ['How do I find a shift or find talent?', 'Choose Find a Shift to open the public shift board, or Find Talent to explore the public talent board. Account registration may be required to apply or connect.'],
  ['Can my pharmacy staff use it too?', 'Yes. Your pharmacy team (assistants, technicians, interns and students) has its own dashboard, including roster, availability, memberships, chat and Pharmacy Hub access according to their role and permissions.'],
  ['Where can I see pricing?', 'Visit the pricing page for the current plans and subscription details. You can access it from the navigation or footer.'],
];

function Logo({ footer = false }: { footer?: boolean }) { return <Link href={publicRoutes.home} className={`logo ${footer ? 'footer-logo' : ''}`} aria-label="ChemistTasker home"><img src="/assets/calculator-wordmark.png" alt="ChemistTasker — Pharmacy Workforce Platform" /></Link>; }
function LinkButton({ children, path, secondary = false }: { children: React.ReactNode; path: string; secondary?: boolean }) { return <Link className={`button ${secondary ? 'secondary' : 'primary'}`} href={path}>{children}<ArrowUpRight size={17} /></Link>; }

export default function LandingPage({ focusPlatformSection = false }: { focusPlatformSection?: boolean }) {
  const {user,status,reload}=useSession();
  const startPath=user?publicRoutes.dashboard:publicRoutes.register;
  const [staffRole, setStaffRole] = useState(0);
  const [rotationEnabled, setRotationEnabled] = useState(true);
  const [railInView, setRailInView] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [pageVisible, setPageVisible] = useState(false);
  const [roleHovered, setRoleHovered] = useState(false);
  const [roleFocused, setRoleFocused] = useState(false);
  const [roleAnnouncement, setRoleAnnouncement] = useState('');
  const staffRailRef = useRef<HTMLDivElement>(null);
  const staffCarouselRef = useRef<HTMLDivElement>(null);
  const previousRoleFrames = useRef(new Map<string, { x: number; photoHeight: number }>());
  const roleAnimations = useRef<Animation[]>([]);
  const refocusRole = useRef(false);
  const centerIndex = Math.floor(staffPersonas.length / 2);
  const orderedStaff = staffPersonas.map((_, position) => {
    const index = (staffRole + position - centerIndex + staffPersonas.length) % staffPersonas.length;
    return { persona: staffPersonas[index], index };
  });

  const selectStaffRole = useCallback((index: number, manual = true) => {
    if (manual) {
      setRotationEnabled(false);
      setRoleAnnouncement(`${staffPersonas[index].label} workspace selected`);
    }
    if (index === staffRole) return;
    const rail = staffRailRef.current;
    refocusRole.current = !!rail?.contains(document.activeElement);
    const before = new Map<string, { x: number; photoHeight: number }>();
    if (rail && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const railX = rail.getBoundingClientRect().left;
      rail.querySelectorAll<HTMLElement>('button[data-role-index]').forEach(button => {
        const box = button.getBoundingClientRect();
        const photo = button.querySelector('.staff-persona-figure')!.getBoundingClientRect();
        before.set(button.dataset.roleIndex!, { x: box.left + box.width / 2 - railX, photoHeight: photo.height });
      });
    }
    previousRoleFrames.current = before;
    setStaffRole(index);
  }, [staffRole]);

  useEffect(() => {
    const rail = staffRailRef.current;
    if (!rail || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      setRailInView(entry.isIntersecting && entry.intersectionRatio >= 0.6);
    }, { threshold: 0.6 });
    observer.observe(rail);

    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setMotionAllowed(!preference.matches);
    const syncVisibility = () => setPageVisible(!document.hidden);
    syncMotion();
    syncVisibility();
    preference.addEventListener('change', syncMotion);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      observer.disconnect();
      preference.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (!rotationEnabled || !railInView || !motionAllowed || !pageVisible || roleHovered || roleFocused) return;
    const timer = window.setTimeout(() => {
      const rail = staffRailRef.current?.getBoundingClientRect();
      if (!rail || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches
        || staffCarouselRef.current?.contains(document.activeElement)) return;
      const visibleHeight = Math.min(rail.bottom, window.innerHeight) - Math.max(0, rail.top);
      if (visibleHeight < rail.height * 0.6) return;
      selectStaffRole((staffRole + 1) % staffPersonas.length, false);
    }, roleDwellMs);
    return () => window.clearTimeout(timer);
  }, [rotationEnabled, railInView, motionAllowed, pageVisible, roleHovered, roleFocused, staffRole, selectStaffRole]);
  const activeStaff = staffPersonas[staffRole];
  const isManager = activeStaff.signupRole === null;
  const roleSignupLabel = activeStaff.signupRole === 'OWNER' ? 'Create a pharmacy owner account'
    : activeStaff.signupRole === 'PHARMACIST' ? 'Create a pharmacist account' : 'Create a pharmacy team account';
  useEffect(() => {
    if (!focusPlatformSection) return;
    const section = window.location.hash.slice(1);
    if (!['features', 'workspaces', 'how-it-works'].includes(section)) return;
    // The explicit platform view may mount after Next first handles the hash.
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(section);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusPlatformSection]);

  useLayoutEffect(() => {
    const rail = staffRailRef.current;
    const selected = rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!rail || !selected) return;
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stopRoleAnimations = () => {
      roleAnimations.current.forEach(animation => animation.cancel());
      roleAnimations.current = [];
    };
    stopRoleAnimations();
    // Lay out the carousel at its destination, then animate only transforms.
    // This keeps the selected portrait and its preview aligned without moving the page.
    const railBox = rail.getBoundingClientRect();
    const selectedBox = selected.getBoundingClientRect();
    rail.scrollTo({
      left: rail.scrollLeft + selectedBox.left - railBox.left - (rail.clientWidth - selectedBox.width) / 2,
      behavior: 'instant',
    });
    if (refocusRole.current && document.activeElement !== selected) selected.focus({ preventScroll: true });
    refocusRole.current = false;
    const before = previousRoleFrames.current;
    previousRoleFrames.current = new Map();
    if (motionPreference.matches || !before.size) return;
    const animationOptions = { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' };
    rail.querySelectorAll<HTMLElement>('button[data-role-index]').forEach(button => {
      const previous = before.get(button.dataset.roleIndex!);
      if (!previous) return;
      const box = button.getBoundingClientRect();
      const shift = previous.x - (box.left + box.width / 2 - railBox.left);
      // Roles wrapping round the ends should not fly across the whole strip.
      if (Math.abs(shift) > 1 && (button === selected || Math.abs(shift) < rail.clientWidth * .72)) {
        roleAnimations.current.push(button.animate([
          { transform: `translateX(${shift}px)` }, { transform: 'translateX(0)' },
        ], animationOptions));
      }
      const figure = button.querySelector<HTMLElement>('.staff-persona-figure')!;
      const height = figure.getBoundingClientRect().height;
      if (height && Math.abs(height - previous.photoHeight) > 1) {
        const scale = previous.photoHeight / height;
        roleAnimations.current.push(figure.animate([
          { transform: `scale(${scale})` }, { transform: 'scale(1)' },
        ], animationOptions));
      }
    });
    motionPreference.addEventListener('change', stopRoleAnimations);
    return () => {
      stopRoleAnimations();
      motionPreference.removeEventListener('change', stopRoleAnimations);
    };
  }, [staffRole]);

  return <>
    <PublicHeader skipTarget="main" hasPlatformSections/>
    <main id="main" className="landing-main">
      <section className="hero">
        <div className="container hero-shell">
          <div className="hero-grid">
            <div className="hero-copy">
              <h1>Locum shifts.<br/>Pharmacy teams.<br/><span>Better together.</span></h1>
              <p className="hero-description">Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform.</p>
              <div className="button-row"><LinkButton path={publicRoutes.publicShifts}>Find a Shift</LinkButton><LinkButton path={publicRoutes.publicTalent} secondary>Find Talent</LinkButton></div>
              <nav className="hero-personas" aria-label="Explore ChemistTasker workspaces">
                <a href="#workspaces" data-persona="owner" onClick={()=>selectStaffRole(0)}><i aria-hidden="true"/>For pharmacy owners</a>
                <a href="#workspaces" data-persona="pharmacist" onClick={()=>selectStaffRole(2)}><i aria-hidden="true"/>Pharmacist</a>
                <a href="#workspaces" data-persona="other-staff" onClick={()=>selectStaffRole(4)}><i aria-hidden="true"/>Pharmacy team</a>
                <Link href={user?publicRoutes.dashboard:`${publicRoutes.register}?role=EXPLORER`} data-persona="explorer"><i aria-hidden="true"/>New to pharmacy</Link>
              </nav>
            </div>
            <figure className="hero-visual">
              <div className="photo-main"><Image src="/assets/pharmacist-priya.jpg" alt="Pharmacy professional in a bright community pharmacy" fill priority sizes="(max-width: 480px) 91vw, (max-width: 880px) 86vw, 44vw"/></div>
              <div className="photo-small"><Image src="/assets/hero-pharmacy-assistant.webp" alt="Pharmacy assistant in a navy uniform" fill sizes="(max-width: 480px) 39vw, (max-width: 880px) 35vw, 19vw"/></div>
              <figcaption className="photo-caption"><span className="tiny-dot" aria-hidden="true"/>People at the heart of pharmacy.</figcaption>
            </figure>
          </div>
        </div>
      <div className="container value-strip"><div><Building2/><span>Pharmacy-first<br/><strong>Built around pharmacy work</strong></span></div><div><Users/><span>A space for every role<br/><strong>From your team to wider talent</strong></span></div><div><Smartphone/><span>Web &amp; mobile<br/><strong>Wherever work takes you</strong></span></div><div><ShieldCheck/><span>Role-aware access<br/><strong>The right tools for each person</strong></span></div></div></section>


      <section className="container public-board-showcase" aria-labelledby="public-board-title">
        <div className="section-heading">
          <div><p className="eyebrow">THE MARKETPLACE, BEFORE YOU SIGN IN</p><h2 id="public-board-title">Jobs and talent should be easy to inspect.</h2></div>
          <p>Two clear public entry points keep discovery simple, while the dashboard handles the operational work behind each match.</p>
        </div>
        <div className="public-board-grid">
          <Link className="public-board-card" href={publicRoutes.publicShifts}>
            <span className="public-board-label"><BriefcaseBusiness size={18}/> PUBLIC SHIFT BOARD</span>
            <h3>Find pharmacy work around the life you actually have.</h3>
            <p>Browse opportunities with the details needed to decide whether a shift is worth opening.</p>
            <span className="public-filter-row"><span>Location</span><span>Date</span><span>Role</span></span>
            <span className="text-link">Explore shifts <ArrowRight size={18}/></span>
          </Link>
          <Link className="public-board-card" href={publicRoutes.publicTalent}>
            <span className="public-board-label"><Users size={18}/> PUBLIC TALENT BOARD</span>
            <h3>Find pharmacy people, not another pile of CVs.</h3>
            <p>Move from talent discovery into the ChemistTasker workflow without disconnecting the person from the shift.</p>
            <span className="public-filter-row"><span>Profession</span><span>Location</span><span>Availability</span></span>
            <span className="text-link">Explore talent <ArrowRight size={18}/></span>
          </Link>
        </div>
      </section>


      <section id="workspaces" tabIndex={-1} className="section container persona-showcase" aria-labelledby="workspaces-title">
        <div className="center-heading persona-heading">
          <h2 id="workspaces-title">See what ChemistTasker adds to your working day.</h2>
          <p>Choose a role below to see the tools you’d use in a typical pharmacy day.</p>
        </div>
        <div className="pharmacy-team-portrait">
          <Image src="/assets/personas/pharmacy-team.png" alt="The people who make up a pharmacy team" width={1672} height={941} sizes="(max-width: 780px) calc(100vw - 44px), (max-width: 1094px) calc(100vw - 64px), 1030px" />
        </div>
        <div ref={staffCarouselRef}
          onPointerEnter={event => { if (event.pointerType === 'mouse') setRoleHovered(true); }}
          onPointerLeave={event => { if (event.pointerType === 'mouse') setRoleHovered(false); }}
          onFocus={() => setRoleFocused(true)}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setRoleFocused(false); }}
        >
          <div className="staff-persona-showcase">
            <div className="staff-rail-controls">
              <p id="staff-role-label" className="staff-role-label">Choose your role</p>
              <button type="button" className="staff-rotation-button"
                onClick={() => setRotationEnabled(enabled => !enabled)}
                aria-controls="staff-portrait-rail staff-workspace"
              >
                {rotationEnabled ? <Pause size={15} aria-hidden="true"/> : <Play size={15} aria-hidden="true"/>}
                {rotationEnabled ? 'Pause rotation' : 'Start rotation'}
              </button>
            </div>
            <div id="staff-portrait-rail" ref={staffRailRef} className="staff-persona-rail" role="group" aria-labelledby="staff-role-label">
              {orderedStaff.map(({ persona, index }) => (
                <button
                  key={persona.label}
                  type="button"
                  className="staff-persona"
                  style={{ '--staff-accent': persona.accent } as React.CSSProperties}
                  data-role-index={index}
                  aria-pressed={index === staffRole}
                  aria-controls="staff-workspace"
                  aria-label={`Show ${persona.label} benefits`}
                  onClick={() => selectStaffRole(index)}
                >
                  <span className="staff-persona-figure">
                    <Image className="staff-persona-image" src={persona.image} alt="" fill sizes="(max-width: 620px) 180px, 224px" />
                  </span>
                  <span className="staff-persona-role">{persona.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div id="staff-workspace" className="role-panel persona-board" data-accent={activeStaff.group} style={{ '--staff-accent': activeStaff.accent } as React.CSSProperties}>
            <div className="role-copy persona-copy" key={`copy-${staffRole}`}>
              <div className="staff-persona-detail">
                <p className="staff-persona-current">{activeStaff.label}</p>
                <h3>{activeStaff.heading}</h3>
                <p>{activeStaff.detail}</p>
                <ul className="staff-persona-tools" aria-label={`${activeStaff.label} tools`}>
                  {activeStaff.tools.map(tool => <li key={tool}>{tool}</li>)}
                </ul>
              </div>
              <ul className="check-list">{activeStaff.benefits.map(benefit => <li key={benefit}><Check/>{benefit}</li>)}</ul>
              {isManager && status === 'anonymous' &&
                <p>Manager access comes from your pharmacy owner’s invitation. Use the account they invited. <strong>No invitation yet?</strong> Ask your pharmacy owner to send one to the email you use for ChemistTasker.</p>}
              <div className="persona-actions">
                {status === 'authenticated' && <LinkButton path={publicRoutes.dashboard}>Open my workspace</LinkButton>}
                {status === 'anonymous' && (isManager
                  ? <LinkButton path={loginHref(publicRoutes.adminInvitations)}>Sign in to check invitations</LinkButton>
                  : <LinkButton path={`${publicRoutes.register}?role=${activeStaff.signupRole}`}>{roleSignupLabel}</LinkButton>)}
                {status === 'loading' && <span role="status">Checking your session…</span>}
                {status === 'unavailable' && <button type="button" className="button secondary" onClick={() => void reload()}>Retry account check</button>}
                <Link className="text-link persona-secondary" href={activeStaff.secondaryPath}>{activeStaff.secondary}<ArrowRight size={18}/></Link>
              </div>
            </div>
            <div className="workspace-demo persona-demo" key={`demo-${staffRole}`}>
              <div className="workspace-top">
                <span className="persona-mark"><Users size={20}/></span>
                <strong>{activeStaff.label} workspace</strong>
                <span className="demo-tag">Product pathway</span>
              </div>
              <div className="workspace-welcome">
                <h4>{activeStaff.workspaceTitle}</h4>
                <p>{activeStaff.workspaceDescription}</p>
              </div>
              <div className="workspace-items persona-steps">
                {activeStaff.steps.map(([title, detail], i) => <div key={title}>
                  <span className="workspace-index">0{i + 1}</span>
                  <span className="workspace-step-copy"><strong>{title}</strong><small>{detail}</small></span>
                </div>)}
              </div>
              <p className="illustration-note">Illustrative workflow preview — available tools depend on role and permissions.</p>
            </div>
          </div>
          <p className="staff-selection-status" role="status">{roleAnnouncement}</p>
        </div>
      </section>

      <section id="features" tabIndex={-1} className="section container"><div className="section-heading"><div><p className="eyebrow">LESS JUGGLING. MORE CONNECTION.</p><h2>Everything your workforce needs.<br/><span className="muted-heading">Finally, in one place.</span></h2></div><p>From filling a shift to keeping your team in the loop.<br/>Make room for a more organised working day.</p></div><div className="feature-grid">{features.map(({icon:Icon,title,text,colour,items})=><article className="feature-card" key={title}><span className={`icon-box ${colour}`}><Icon size={23}/></span><h3>{title}</h3><p>{text}</p><details className="feature-more"><summary><span className="show-more">Show more</span><span className="show-less">Show less</span><ChevronDown size={18} aria-hidden="true"/></summary><ul>{items.map(item=><li key={item}>{item}</li>)}</ul></details></article>)}</div><p className="catalogue-disclaimer">Your available tools depend on your professional role, verification, memberships and plan. Public communities and private team spaces have different audiences.</p><div className="clinical-utility"><Link className="hero-calculator" href={publicRoutes.calculator}><span className="hero-calculator-icon"><MeasuringCylinder/></span><span className="hero-calculator-copy"><span className="hero-calculator-kicker">CLINICAL UTILITY</span><strong>Children’s dose calculator</strong><span>Oral anti-infectives · Source-linked doses</span></span><ArrowUpRight size={18} aria-hidden="true"/></Link></div><div className="feature-jumps"><a className="text-link" href="#escalation">Watch the five-tier concept <ArrowRight size={18}/></a></div></section>
      <TierExplainer/>

      <section id="how-it-works" tabIndex={-1} className="workflow-section"><div className="container workflow-grid"><div><p className="eyebrow">A LITTLE MORE ORDER. A LOT MORE EASE.</p><h2>Make space for<br/>a smoother day.</h2><p className="section-description">Keep the plan visible, the team informed and the next step clear. Your pharmacy’s everyday work deserves a place of its own.</p><ul className="check-list"><li><Check/> Plan tasks and events in a shared calendar</li><li><Check/> Stay across availability and coverage</li><li><Check/> Keep updates close to the work</li></ul><Link className="text-link" href={startPath}>Bring your team together <ArrowRight size={18}/></Link></div><div className="calendar-demo" aria-label="Illustrative pharmacy calendar"><div className="demo-top"><div><span className="demo-label">YOUR PHARMACY, AT A GLANCE</span><h3>The day ahead</h3></div><span className="demo-tag">Product preview</span></div><div className="calendar-heading"><strong>Monday, 7 September</strong><CalendarDays size={18}/></div><div className="week-row">{['MON','TUE','WED','THU','FRI'].map((d,i)=><div key={d} className={i===0?'selected':''}><span>{d}</span><strong>{7+i}</strong></div>)}</div><div className="task-row"><span className="task-time">08:30</span><span className="task-line purple-line"/><div><strong>Opening checklist</strong><span>Daily tasks · Pharmacy team</span></div><span className="status done">Done</span></div><div className="task-row"><span className="task-time">10:00</span><span className="task-line cyan-line"/><div><strong>Team handover</strong><span>Keep everyone in the loop</span></div><span className="status">Upcoming</span></div><div className="task-row"><span className="task-time">14:00</span><span className="task-line pink-line"/><div><strong>Stock review</strong><span>A little planning goes a long way</span></div><span className="status">Upcoming</span></div><div className="demo-bottom"><CheckCheck size={17}/> A shared plan. A connected team.</div></div></div></section>


      <section className="container mobile-app-placement" aria-labelledby="mobile-app-title">
        <div className="mobile-app-promo">
            <div className="mobile-app-promo-intro"><span className="mobile-app-promo-icon"><Smartphone size={24}/></span><div><h2 id="mobile-app-title">Take ChemistTasker with you</h2><p>Get faster shift updates, easier scheduling and your pharmacy workflow wherever the day takes you.</p></div></div>
            <div className="mobile-app-promo-links"><a href={mobileAppLinks.googlePlay} target="_blank" rel="noopener noreferrer" aria-label="Download ChemistTasker on Google Play"><img src="/assets/google-play-badge.svg" alt="Get it on Google Play"/></a><a href={mobileAppLinks.appStore} target="_blank" rel="noopener noreferrer" aria-label="Download ChemistTasker on the App Store"><img src="/assets/app-store-badge.svg" alt="Download on the App Store"/></a></div>
          </div>
      </section>

      <section className="community-section"><div className="container community-grid"><div className="community-photos"><img src="/assets/pharmacist-mina.jpg" alt="Pharmacy team member" loading="lazy"/><img src="/assets/pharmacist-rahul.jpg" alt="Pharmacy professional" loading="lazy"/><div className="community-pill"><MessageCircle size={18}/> A real sense of connection.</div></div><div><p className="eyebrow">MORE THAN A ROSTER</p><h2>Good teams stay<br/>in the loop.</h2><p className="section-description">Learn with the wider pharmacy community in six public hubs. Keep your own pharmacy’s updates and internal staff discussions in private team spaces.</p><div className="community-features"><span><MessageCircle/> Team chat</span><span><Bell/> Announcements</span><span><Users/> Community polls</span><span><GraduationCap/> Talent Hub</span></div><Link className="text-link" href={publicRoutes.hubs}>Explore pharmacy communities <ArrowRight size={18}/></Link></div></div></section>

      <JournalTeaser/>

      <section className="section container faq-section"><div><p className="eyebrow">A FEW THINGS YOU MIGHT BE WONDERING</p><h2>Let’s clear things up.</h2><p>Getting started should feel simple.</p></div><div className="faq-list">{faqs.map(([q,a])=><details key={q}><summary>{q}<Plus size={19}/></summary><p>{a}</p></details>)}</div></section>
      <section className="container final-cta"><div><p className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</p><h2>A more connected pharmacy.<br/>A better working day.</h2><p>Bring your people and your plans together with ChemistTasker.</p></div><LinkButton path={startPath}>{user?'Open my dashboard':'Create an account'}</LinkButton><div className="cta-circle" aria-hidden="true"/></section>
    </main>
    <footer className="landing-footer-shell"><div className="container footer landing-footer">
      <div className="footer-main"><div><Logo footer/><p>The people behind every pharmacy.<br/>The platform bringing them together.</p></div><div><h2>Platform</h2><a href="#features">Features</a><Link href={publicRoutes.publicShifts}>Find a Shift</Link><Link href={publicRoutes.publicTalent}>Find Talent</Link><Link href={publicRoutes.pricing}>Pricing</Link><Link href={publicRoutes.organizationPricing}>Organisations</Link></div><div><h2>Your workspace</h2><a href="#workspaces" onClick={()=>selectStaffRole(0)}>Owner</a><a href="#workspaces" onClick={()=>selectStaffRole(2)}>Pharmacist</a><a href="#workspaces" onClick={()=>selectStaffRole(4)}>Pharmacy team</a><Link href={user?publicRoutes.dashboard:`${publicRoutes.register}?role=EXPLORER`}>New to pharmacy</Link></div><div><h2>Ready when you are</h2><AccountControls/><span className="footer-caption">Made for Australian pharmacies.</span></div></div>
      <nav className="landing-footer-links" aria-label="Official ChemistTasker links">
        {officialLinks.map(([label, url, Icon]) => (
          <a key={url} href={url}><Icon aria-hidden="true" focusable="false" fontSize="inherit" />{label}</a>
        ))}
      </nav>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} ChemistTasker. All rights reserved.</span><div><Link href={publicRoutes.privacy}>Privacy policy</Link><Link href={publicRoutes.terms}>Terms of service</Link></div><span>People. Pharmacy. Possibility.</span></div></div></footer>
  </>;
}
