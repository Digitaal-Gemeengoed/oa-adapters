<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\Migration;

use OCP\FilesMetadata\IFilesMetadataManager;
use OCP\FilesMetadata\Model\IMetadataValueWrapper;
use OCP\Migration\IOutput;
use OCP\Migration\IRepairStep;

/**
 * De metadata van de assistent bij een bestand of map: oa-afdruk (de
 * identificatie in het platform, zoals in het bestand) en oa-kenmerken (wat
 * de lijst toont). Voor iedereen die het bestand ziet hetzelfde; wijzigen mag
 * wie het bestand mag wijzigen (via WebDAV PROPPATCH nc:metadata-oa-…).
 */
class InitMetadata implements IRepairStep {
	public function __construct(
		private IFilesMetadataManager $metadataManager,
	) {
	}

	public function getName(): string {
		return 'Office Assistent: metadata oa-afdruk en oa-kenmerken';
	}

	public function run(IOutput $output): void {
		self::zorgVoor($this->metadataManager);
	}

	/**
	 * Ook bij het laden van Bestanden (zie LaadBestanden): niet elke manier van
	 * installeren draait de reparatiestappen, en een sleutel die al eens zonder
	 * deze stap werd geschreven, staat op "niet wijzigen". Kost niets als alles al klopt.
	 */
	public static function zorgVoor(IFilesMetadataManager $metadataManager): void {
		foreach (['oa-afdruk', 'oa-kenmerken'] as $sleutel) {
			$metadataManager->initMetadata($sleutel, IMetadataValueWrapper::TYPE_STRING, false, IMetadataValueWrapper::EDIT_REQ_WRITE_PERMISSION);
		}
	}
}
