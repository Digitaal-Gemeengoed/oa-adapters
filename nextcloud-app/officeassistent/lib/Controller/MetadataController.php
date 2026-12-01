<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\Controller;

use OCA\OfficeAssistent\AppInfo\Application;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCSController;
use OCP\Files\IRootFolder;
use OCP\FilesMetadata\IFilesMetadataManager;
use OCP\IRequest;
use OCP\IUserSession;

/**
 * De metadata oa-afdruk en oa-kenmerken van een bestand of map zetten.
 *
 * Niet via WebDAV (PROPPATCH nc:metadata-…): Nextcloud 33 zet na de eerste
 * wijziging het schrijfrecht van zo'n sleutel terug op "niet wijzigen"
 * (saveMetadata neemt de waarde over in de bekende sleutels, zonder het recht).
 * Hier controleren we zelf: wie het bestand mag wijzigen, mag de metadata
 * zetten. Lezen gaat wel via WebDAV (PROPFIND), ook in de lijst van Bestanden.
 */
class MetadataController extends OCSController {
	private const SLEUTELS = ['oa-afdruk', 'oa-kenmerken'];

	public function __construct(
		IRequest $request,
		private IRootFolder $rootFolder,
		private IUserSession $userSession,
		private IFilesMetadataManager $metadataManager,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[ApiRoute(verb: 'PUT', url: '/api/v1/metadata/{fileId}')]
	public function zet(int $fileId, string $sleutel, ?string $waarde = null): DataResponse {
		if (!in_array($sleutel, self::SLEUTELS, true)) {
			return new DataResponse(['melding' => 'Onbekende sleutel.'], Http::STATUS_BAD_REQUEST);
		}
		if ($waarde !== null && (strlen($waarde) > 8000 || json_decode($waarde) === null)) {
			return new DataResponse(['melding' => 'De waarde is geen geldige json (of te lang).'], Http::STATUS_BAD_REQUEST);
		}
		$gebruiker = $this->userSession->getUser();
		$node = $gebruiker === null ? null : $this->rootFolder->getUserFolder($gebruiker->getUID())->getFirstNodeById($fileId);
		if ($node === null) {
			return new DataResponse(['melding' => 'Dit bestand is niet gevonden.'], Http::STATUS_NOT_FOUND);
		}
		if (!$node->isUpdateable()) {
			return new DataResponse(['melding' => 'Je mag dit bestand niet wijzigen.'], Http::STATUS_FORBIDDEN);
		}
		$metadata = $this->metadataManager->getMetadata($fileId, true);
		if ($waarde === null) {
			$metadata->unset($sleutel);
		} else {
			$metadata->setString($sleutel, $waarde);
		}
		$this->metadataManager->saveMetadata($metadata);
		return new DataResponse([]);
	}
}
