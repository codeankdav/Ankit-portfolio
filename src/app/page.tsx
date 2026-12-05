import Navbar from "@/components/Navbar";
import Hero from "@/components/Hero";
import About from "@/components/About";
import Skills from "@/components/Skills";
import Projects from "@/components/Projects";
import Experience from "@/components/Experience";
import Achievements from "@/components/Achievements";
import Footer from "@/components/Footer";
import CustomCursor from "@/components/CustomCursor";
import ScrollProgress from "@/components/ScrollProgress";
import CinematicFlow from "@/components/CinematicFlow";
import { PublicCmsProvider } from "@/components/PublicCmsProvider";
import { getPublicPortfolioViewModel } from "@/lib/public-cms";

export default async function Home() {
  const cms = await getPublicPortfolioViewModel();

  return (
    <PublicCmsProvider value={cms}>
      <ScrollProgress />
      <CustomCursor />
      <CinematicFlow />
      <main id="portfolio-content">
        <Navbar />
        <Hero />
        {cms.visibility.showAbout && <About />}
        {cms.visibility.showSkills && <Skills />}
        {cms.visibility.showProjects && <Projects />}
        {cms.visibility.showExperience && <Experience />}
        {cms.visibility.showAchievements && <Achievements />}
        <Footer />
      </main>
    </PublicCmsProvider>
  );
}
