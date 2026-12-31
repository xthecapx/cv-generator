import { parse, stringify } from 'yaml';
import { ContactInfo, CvData, CvItem, CvProperties, CvSection } from "../types";


export const CV_STORAGE_KEY = 'cvData';

// A Markdown bullet: `-` or `*` followed by whitespace. `*emphasis*` lines are not bullets.
const BULLET_PATTERN = /^[-*]\s+/;

const isBullet = (line: string) => BULLET_PATTERN.test(line);
const bulletText = (line: string) => line.replace(BULLET_PATTERN, '');

export function parseYamlFrontmatter(markdown: string): { properties: CvProperties, content: string } {
  const frontmatterRegex = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const match = normalized.match(frontmatterRegex);

  if (!match) {
    return { properties: {}, content: normalized };
  }

  const [, frontmatter, content] = match;
  
  try {
    const properties = parse(frontmatter) as CvProperties;
    return { 
      properties: properties && typeof properties === 'object' && !Array.isArray(properties) ? properties : {},
      content: content.trim() 
    };
  } catch (error) {
    console.error('Error parsing frontmatter:', error);
    return { properties: {}, content: normalized };
  }
}

export function markdownToCv(markdown: string): CvData {
  const { properties, content } = parseYamlFrontmatter(markdown);
  const lines = content.split('\n').filter(line => line.trim());
  const cv: CvData = {
    properties: Object.keys(properties).length > 0 ? properties : undefined,
    contact: {
      name: '',
      title: '',
      phone: '',
      email: '',
      location: '',
      links: []
    },
    sections: []
  };

  let currentSection: CvSection | null = null;
  let currentItem: CvItem | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith('# ')) {
      cv.contact.name = line.replace('# ', '');
      
      while (i + 1 < lines.length && isBullet(lines[i + 1].trim())) {
        i++;
        const entry = bulletText(lines[i].trim());
        const separator = entry.indexOf(':');
        if (separator < 1) continue;
        const key = entry.slice(0, separator).trim();
        const value = entry.slice(separator + 1).trim();
        if (!key || !value) continue;
        if (key.toLowerCase() === 'title') {
          cv.contact.title = value;
        } else if (key.toLowerCase() === 'phone') {
          cv.contact.phone = value;
        } else if (key.toLowerCase() === 'location') {
          cv.contact.location = value;
        } else if (key.toLowerCase() === 'email') {
          cv.contact.email = value;
        } else if (['linkedin', 'github'].includes(key.toLowerCase())) {
          cv.contact.links.push({
            text: key,
            url: value
          });
        } else {
          (cv.contact.details ??= []).push({ label: key, value });
        }
      }
      continue;
    }

    if (line.startsWith('## ')) {
      if (currentSection) {
        cv.sections.push(currentSection);
      }
      
      const title = line.replace('## ', '');
      currentSection = {
        title: title.replace('\\break', '').trim(),
        items: [],
        break: title.includes('\\break')
      };
      currentItem = null;
      continue;
    }

    if (isBullet(line) && currentSection && !currentItem) {
      currentItem = {
        details: []
      };
      currentItem.details.push(bulletText(line));
      currentSection.items.push(currentItem);
      continue;
    }

    if (line.startsWith('### ')) {
      if (currentSection) {
        const headerLine = line.replace('### ', '');
        const hasBreak = headerLine.endsWith('\\break');
        const cleanHeader = hasBreak ? headerLine.slice(0, -6).trim() : headerLine;
        const [primary, primaryRight] = cleanHeader.split(' | ');
        currentItem = {
          primary,
          primaryRight,
          details: [],
          break: hasBreak
        };
        currentSection.items.push(currentItem);
      }
      continue;
    }

    if (line.startsWith('#### ') && currentItem) {
      const headerLine = line.replace('#### ', '');
      const hasBreak = headerLine.endsWith('\\break');
      const cleanHeader = hasBreak ? headerLine.slice(0, -6).trim() : headerLine;
      const [secondary, secondaryRight] = cleanHeader.split(' | ');
      if ((currentItem.secondary !== undefined || currentItem.details.length) && currentSection) {
        // A further #### under the same ###, or a #### after intro text: start a new
        // item without a primary, so earlier roles aren't overwritten, the company
        // header isn't repeated and the intro stays above the role.
        currentItem = { details: [] };
        currentSection.items.push(currentItem);
      }
      currentItem.secondary = secondary;
      currentItem.secondaryRight = secondaryRight;
      // Directly under its ###, the role shares the company's item, so the break
      // moves both to the new page rather than stranding the company header.
      if (hasBreak) currentItem.break = true;
      continue;
    }

    if (isBullet(line) && currentItem && currentSection) {
      if (currentItem.plain) {
        // Bullets after a paragraph get their own item, so they keep their markers.
        currentItem = { details: [] };
        currentSection.items.push(currentItem);
      }
      currentItem.details.push(bulletText(line));
      continue;
    }

    // Any other line is paragraph text, rendered without bullets. It joins the
    // current paragraph, or sits directly under a ### / #### heading; otherwise
    // (straight after ##, or after bullets) it starts an item of its own.
    if (currentSection) {
      if (!currentItem || (!currentItem.plain && currentItem.details.length)) {
        currentItem = { details: [] };
        currentSection.items.push(currentItem);
      }
      currentItem.plain = true;
      currentItem.details.push(line);
    }
  }

  if (currentSection) {
    cv.sections.push(currentSection);
  }

  return cv;
}

export function cvToMarkdown(cv?: CvData): string {
  if (!cv) return '';

  let markdown = '';

  if (cv.properties && Object.keys(cv.properties).length > 0) {
    markdown += `---\n${stringify(cv.properties)}---\n\n`;
  }

  markdown += `# ${cv.contact.name}\n`;
  markdown += `- title: ${cv.contact.title}\n`;
  markdown += `- Location: ${cv.contact.location}\n`;
  markdown += `- Phone: ${cv.contact.phone}\n`;
  markdown += `- Email: ${cv.contact.email}\n`;
  
  cv.contact.links.forEach(link => {
    markdown += `- ${link.text}: ${link.url}\n`;
  });
  cv.contact.details?.forEach(detail => {
    markdown += `- ${detail.label}: ${detail.value}\n`;
  });

  markdown += '\n';

  cv.sections.forEach(section => {
    markdown += `## ${section.title}${section.break ? ' \\break' : ''}\n`;
    
    section.items.forEach(item => {
      if (item.primary) {
        const header = `### ${item.primary}${item.primaryRight ? ` | ${item.primaryRight}` : ''}${item.break ? ' \\break' : ''}\n`;
        markdown += header;
      }
      if (item.secondary) {
        markdown += `#### ${item.secondary}${item.secondaryRight ? ` | ${item.secondaryRight}` : ''}${item.break && !item.primary ? ' \\break' : ''}\n`;
      }
      
      item.details.forEach(detail => {
        markdown += `${item.plain ? '' : '- '}${detail}\n`;
      });
      markdown += '\n';
    });
  });

  return markdown.trim();
} 

export function validateCvMarkdown(markdown: string): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  const { content } = parseYamlFrontmatter(markdown);
  
  // Validate that content starts with a level 1 heading (#)
  const firstNonEmptyLine = content.split('\n').find(line => line.trim());
  if (!firstNonEmptyLine?.startsWith('# ')) {
    errors.push('CV must start with a level 1 heading (#) containing the name');
  }

  const cv = markdownToCv(markdown);

  // Validate contact information
  const requiredContactFields: (keyof ContactInfo)[] = ['name', 'title', 'email'];
  requiredContactFields.forEach(field => {
    if (!cv.contact[field]) {
      errors.push(`Missing required contact field: ${field}`);
    }
  });

  // Validate sections
  if (!cv.sections.length) {
    errors.push('CV must have at least one section');
  }

  // Validate each section has a title and at least one item
  cv.sections.forEach((section, index) => {
    if (!section.title) {
      errors.push(`Section ${index + 1} is missing a title`);
    }
    if (!section.items.length) {
      errors.push(`Section "${section.title || index + 1}" must have at least one item`);
    }
  });

  return {
    isValid: errors.length === 0,
    errors
  };
}
