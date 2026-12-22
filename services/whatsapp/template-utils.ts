import type {
  WhatsAppMessageTemplate,
  WhatsAppTemplateComponent,
} from '@/services/whatsapp/api.templates';

export type WhatsAppTemplateAnalysis = {
  supported: boolean;
  unsupportedReason?: string;
  requiredParameters: {
    header: string[];
    body: string[];
  };
  parameterExamples: {
    header: string[];
    body: string[];
  };
  headerText?: string;
  bodyText: string;
  footerText?: string;
  buttons: Array<{ type: string; text: string }>;
};

/** Meta requires a phone number for one-tap, zero-tap, and copy-code OTP templates. */
export function isPhoneRequiredWhatsAppAuthenticationTemplate(
  template: WhatsAppMessageTemplate,
): boolean {
  const isAuthenticationTemplate = String(template.category ?? '').toUpperCase() === 'AUTHENTICATION';
  const phoneRequiredOtpTypes = new Set(['ONE_TAP', 'ZERO_TAP', 'COPY_CODE']);
  const otpButtons = (Array.isArray(template.components) ? template.components : [])
    .filter((component) => String(component.type).toUpperCase() === 'BUTTONS')
    .flatMap((component) => component.buttons ?? []);

  return otpButtons.some((button) => {
    const buttonType = String(button.type ?? '').toUpperCase();
    const otpType = String(button.otp_type ?? '').toUpperCase();
    return (isAuthenticationTemplate && buttonType === 'OTP') || phoneRequiredOtpTypes.has(otpType);
  });
}

function getPlaceholders(text: string): {
  values: string[];
  error?: string;
} {
  const matches = [...text.matchAll(/{{\s*([^{}]+?)\s*}}/g)];
  const rawValues = matches.map((match) => match[1].trim());

  if (rawValues.some((value) => !/^\d+$/.test(value))) {
    return {
      values: [],
      error: 'Named template variables are not supported in this first version.',
    };
  }

  const values = [...new Set(rawValues)].sort(
    (a, b) => Number(a) - Number(b),
  );

  if (values.some((value, index) => Number(value) !== index + 1)) {
    return {
      values: [],
      error: 'Template variables must be numbered consecutively starting at {{1}}.',
    };
  }

  return { values };
}

function readExampleValues(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  // Meta normally returns body_text as an array containing one example set.
  // Accept a flat array as well, which is useful for header_text examples.
  const values = Array.isArray(value[0]) ? value[0] : value;

  return values
    .map((item) => typeof item === 'string' ? item.trim() : '')
    .filter(Boolean);
}

export function analyzeWhatsAppTemplate(
  template: WhatsAppMessageTemplate,
): WhatsAppTemplateAnalysis {
  const components = Array.isArray(template.components)
    ? template.components
    : [];

  const result: WhatsAppTemplateAnalysis = {
    supported: true,
    requiredParameters: { header: [], body: [] },
    parameterExamples: { header: [], body: [] },
    bodyText: '',
    buttons: [],
  };

  const fail = (reason: string) => {
    result.supported = false;
    result.unsupportedReason ??= reason;
  };

  for (const component of components) {
    const type = String(component.type || '').toUpperCase();

    if (type === 'HEADER') {
      if (component.format && component.format.toUpperCase() !== 'TEXT') {
        fail('Media headers are not supported yet. This template requires a media attachment.');
        continue;
      }

      if (typeof component.text !== 'string') {
        fail('This template has an unsupported header format.');
        continue;
      }

      result.headerText = component.text;
      const placeholders = getPlaceholders(component.text);

      if (placeholders.error) fail(placeholders.error);
      result.requiredParameters.header = placeholders.values;
      result.parameterExamples.header = readExampleValues(component.example?.header_text);
      continue;
    }

    if (type === 'BODY') {
      if (typeof component.text !== 'string') {
        fail('This template has no supported text body.');
        continue;
      }

      result.bodyText = component.text;
      const placeholders = getPlaceholders(component.text);

      if (placeholders.error) fail(placeholders.error);
      result.requiredParameters.body = placeholders.values;
      result.parameterExamples.body = readExampleValues(component.example?.body_text);
      continue;
    }

    if (type === 'FOOTER') {
      if (typeof component.text === 'string') {
        result.footerText = component.text;
      }
      continue;
    }

    if (type === 'BUTTONS') {
      for (const button of component.buttons || []) {
        const buttonType = String(button.type || '').toUpperCase();

        if (!['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(buttonType)) {
          fail(`The ${buttonType || 'unknown'} button type is not supported yet.`);
          continue;
        }

        if (
          buttonType === 'URL' &&
          typeof button.url === 'string' &&
          /{{\s*[^{}]+?\s*}}/.test(button.url)
        ) {
          fail('Dynamic URL button parameters are not supported yet.');
        }

        result.buttons.push({
          type: buttonType,
          text: typeof button.text === 'string' ? button.text : buttonType,
        });
      }
      continue;
    }

    fail(`The ${type || 'unknown'} template component is not supported yet.`);
  }

  if (!result.bodyText) {
    fail('The template does not contain a supported text body.');
  }

  return result;
}

export function renderWhatsAppTemplateText(
  text: string,
  parameters: string[],
): string {
  return text.replace(/{{\s*(\d+)\s*}}/g, (_match, number: string) => {
    return parameters[Number(number) - 1] ?? '';
  });
}

export function getTemplateComponent(
  template: WhatsAppMessageTemplate,
  type: string,
): WhatsAppTemplateComponent | undefined {
  return template.components?.find(
    (component) => String(component.type).toUpperCase() === type.toUpperCase(),
  );
}
