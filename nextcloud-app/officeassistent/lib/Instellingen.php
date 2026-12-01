<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent;

use OCA\OfficeAssistent\AppInfo\Application;
use OCP\IAppConfig;

/**
 * Het adres van de assistent (de integratielaag), bijvoorbeeld
 * https://oa.haarlem.dev. Uit de instelling `basis` van de app; anders uit
 * instellingen.json in de app (de download van de assistent zet het daar).
 */
class Instellingen {
	public function __construct(
		private IAppConfig $appConfig,
	) {
	}

	public function basis(): string {
		$b = $this->appConfig->getValueString(Application::APP_ID, 'basis', '');
		if ($b === '') {
			$bestand = __DIR__ . '/../instellingen.json';
			if (is_readable($bestand)) {
				$s = json_decode((string)file_get_contents($bestand), true);
				$b = is_array($s) && is_string($s['basis'] ?? null) ? $s['basis'] : '';
			}
		}
		$b = rtrim(trim($b), '/');
		return preg_match('#^https?://[^/\s]+$#', $b) ? $b : '';
	}
}
