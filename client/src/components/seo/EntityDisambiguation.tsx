import ENTITY_FACTS from '../../seo/entityFacts.json';

interface EntityDisambiguationProps {
  /** Wrapper class so each page can match its own layout system. */
  className?: string;
  headingClassName?: string;
  textClassName?: string;
  /** Visual heading level; defaults to h2. */
  as?: 'h2' | 'h3';
}

/**
 * Visible "which Aivis is this?" statement. The text is the same string as the
 * Organization JSON-LD `disambiguatingDescription`, so what crawlers read in the
 * page body and in the schema can never drift apart (see entityFacts.json).
 */
export default function EntityDisambiguation({
  className,
  headingClassName,
  textClassName,
  as: Heading = 'h2',
}: EntityDisambiguationProps) {
  return (
    <section id="about-the-name" aria-labelledby="about-the-name-heading" className={className}>
      <Heading id="about-the-name-heading" className={headingClassName}>
        Which Aivis is this?
      </Heading>
      <p className={textClassName} data-speakable>
        {ENTITY_FACTS.disambiguatingDescription}
      </p>
    </section>
  );
}
